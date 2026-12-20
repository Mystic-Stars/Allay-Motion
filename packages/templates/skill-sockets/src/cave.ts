import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 近处的石柱、卷须与后方凹室共用镜头，但亮面和暗面分批显现。
export const room = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float scale,amount,mist,frame;
uniform sampler2D web;
uniform bool hasWeb;
float glow(vec2 p){return exp(-dot(p,p));}
void main(){
  vec2 p=(screen-.5)*size/scale+vec2(320,180);
  float n=fbm(p*.037,17u);
  float grain=fbm(floor(p*.24)*.32,44u);
  vec2 q=p+vec2(n*4.,grain*3.);
  float leftLight=glow((p-vec2(108,164))/vec2(132,202));
  float rightLight=glow((p-vec2(489,170))/vec2(131,189));
  float vignette=1.-.78*smoothstep(.62,1.22,length((p-vec2(310,188))/vec2(348,241)));
  float tile=glow((p-vec2(285,303))/vec2(211,56));
  float floorLine=294.+.057*(q.x-320.)+4.*sin(.028*q.x);
  float field=0.;
  float slope=sin(.025*q.y+.007*q.x);
  if(q.x<188.+.12*(161.-q.y)+4.*slope){
    field=(.095+.265*leftLight)*(.63+.78*n);
    if(q.x<47. && q.y>177.)field*=.59;
    if(q.x>154. && q.y>120.)field*=.67;
    if(q.y<50.)field*=.66;
  }else if(q.x<223. && q.y<54.-.51*(q.x-158.)){
    field=.23;
  }else if(q.x>337. && q.x<420.){
    field=.10+.105*glow((p-vec2(367,70))/vec2(111,118));
  }else if(q.x>419. && q.y>148.+.06*(q.x-420.)){
    field=(.08+.235*rightLight)*(.6+.59*n);
    if(q.x>519. && q.y>175.)field*=.65;
  }else if(q.x>444. && q.x<499. && q.y<160.){
    field=.19;
  }else if(q.x<229. && q.y>132.)field=.045;
  if(q.y>floorLine){
    field=.095+.22*tile+.145*leftLight;
    if(q.x<58. || q.x>553.)field*=.6;
  }
  vec2 cell=fract((q+vec2(slope*3.,n*7.))/vec2(55,61));
  float seam=smoothstep(0.,.085,min(cell.x,cell.y));
  field*=mix(.77,1.,seam)*(.65+.66*grain);
  // 野生卷须沿墙生长，左右位置和高低错开。后拉初段先见近处的青色亮斑。
  float vine=0.;
  for(int i=0;i<8;i++){
    float k=float(i);
    float x=i<4 ? 64.+k*63. : 427.+(k-4.)*27.;
    float y=i<4 ? 76.+k*4. : 48.+(k-4.)*10.;
    float tip=i<4 ? 304. : 191.;
    float dx=p.x-x-6.*sin(.079*p.y+k)-6.*sin(.147*p.y+4.2*k);
    float plume=exp(-dx*dx/65.)*smoothstep(y-8.,y+21.,q.y)*(1.-smoothstep(tip-9.,tip+1.,q.y));
    vine+=plume*(.25+grain)*(.58+n)*((i==3 || i>=4) ? .35 : .13);
  }
  // 蜘蛛网直接采样用户资源，亮度压低，以免盖住左栏。
  vec2 uv=(p-vec2(-7,27))/vec2(148,114);
  float silk=0.;
  if(hasWeb && all(greaterThan(uv,vec2(0))) && all(lessThan(uv,vec2(1))))
    silk=texture2D(web,vec2(uv.x,1.-uv.y)).a;
  float spill=.62*glow((p-vec2(253,274))/vec2(51,39))+.27*glow((p-vec2(447,303))/vec2(31,12));
  float intensity=(field+vine+spill+.075*silk)*vignette;
  float contrast=.55*n+.45*grain;
  float threshold=clamp(.93-1.88*intensity+.35*(contrast-.5),.08,.97);
  float alpha=smoothstep(-.17,.17,amount-threshold)*smoothstep(0.,.35,amount);
  float fog=mist*smoothstep(.32,.64,intensity)*smoothstep(.19,.65,contrast);
  float early=glow((p-vec2(277,251))/vec2(56,21))*mist*(1.-smoothstep(13.,20.,frame));
  alpha=max(alpha,max(fog,.54*early));
  alpha=mix(alpha,1.,smoothstep(.74,1.,amount));
  vec3 rgb=vec3(.007,.04,.043)+vec3(.097,.88,.855)*intensity;
  gl_FragColor=vec4(pow(clamp(rgb,0.,1.),vec3(2.15)),alpha);
}`;

// 透过真实模型与界面的深度做冷色背光，退场用合成后的亮度保留字面、面板和细边。
export const finish = /* glsl */ `
uniform vec2 size;
uniform float playerDepth,fade,frame,lamp;
vec4 post(vec2 uv){
  vec4 c=texture(sceneColor,uv);
  if(c.a<=.00001)return vec4(0.);
  float d=texture(sceneDepth,uv).r;
  vec3 src=sqrt(clamp(c.rgb/c.a,0.,1.));
  if(d>playerDepth && d<.99999){
    float luma=dot(src,vec3(.26,.6,.14));
    vec2 texel=1.32/size;
    float lit=0.;
    lit+=step(.99999,texture(sceneDepth,uv+vec2(0.,texel.y)).r);
    lit+=step(.99999,texture(sceneDepth,uv-vec2(texel.x,0.)).r)*.74;
    lit+=step(.99999,texture(sceneDepth,uv+vec2(texel.x,0.)).r)*.28;
    vec3 cool=mix(vec3(.018,.03,.061),vec3(.136,.47,.49),smoothstep(.095,.61,luma));
    cool*=.55+.68*smoothstep(.12,.4,src.b);
    cool+=vec3(.12,.81,.81)*min(1.,lit);
    float bright=smoothstep(.56,.78,luma);
    cool=mix(cool,vec3(.87,.92,.77),bright);
    src=mix(src,cool,lamp*(1.-smoothstep(.78,.96,luma)));
    c.rgb=src*src*c.a;
  }
  float energy=dot(src,vec3(.21,.61,.18));
  if(frame>371. && fade<1.){
    // 深色角色与半透明栏底先散开。最后两帧只留亮字和充能条。
    float limit=.94-.83*energy;
    float keep=smoothstep(limit-.135,limit+.115,fade);
    float tail=smoothstep(.07,.37,fade);
    c*=mix(keep*tail,1.,smoothstep(.8,1.,fade));
  }
  return c;
}`;

// 两条线的水平长度和折角不同，沿折线的实际弧长逐步展开。
export const link = /* glsl */ `
varying vec2 screen;
uniform float progress;
uniform vec2 start,elbow,tip;
float stroke(vec2 p,vec2 a,vec2 b,float t,float r,float s){
  vec2 v=b-a;
  float u=clamp(dot(v,p-a)/dot(v,v),0.,clamp(t,0.,1.));
  float w=mix(r,s,u)+.38*sin(u*22.)+.25*cos(u*47.);
  return length(p-a-u*v)-w;
}
void main(){
  vec2 p=screen*vec2(200.,98.);
  float d=min(length(p-start)-3.85,stroke(p,start,elbow,progress/.83,.7,3.4));
  if(progress>.83)d=min(d,stroke(p,elbow,tip,(progress-.83)/.17,3.1,3.7));
  gl_FragColor=vec4(.96,.95,.95,1.-smoothstep(-.6,.55,d));
}`;

export const panel = /* glsl */ `
varying vec2 screen;
uniform vec3 tone;
uniform float fillPixels,alpha;
uniform bool rightHand;
void main(){
  vec2 p=screen*vec2(209.,59.);
  vec2 q=min(p,vec2(209,59)-p);
  vec2 origin=rightHand?vec2(29,30):vec2(8,31);
  vec2 b=min(p-origin,origin+vec2(173,19.75)-p);
  float edge=min(b.x,b.y);
  vec4 col=vec4(rightHand?vec3(.018,.012,.012):vec3(.002,.005,.007),.66);
  if(min(q.x,q.y)<1.)col=vec4(tone*.3,.53);
  if(edge>0.)col=vec4(vec3(.001),.89);
  if(edge>=0.&&edge<1.4)col=vec4(mix(tone,vec3(1),screen.x*.62),.94);
  if(edge>3.8&&p.x<origin.x+3.8+fillPixels){
    vec3 fill=mix(tone*(rightHand?.92:.69),mix(tone,vec3(1.),.84),smoothstep(.24,.83,screen.x));
    col=vec4(fill,1.);
  }
  gl_FragColor=vec4(col.rgb,col.a*alpha);
}`;
