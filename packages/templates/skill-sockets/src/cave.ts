import { GLSL_NOISE } from '../../_lib/src/shader-kit';

export const room = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float scale,amount;
uniform sampler2D web;
uniform bool hasWeb;
float glow(vec2 p){return exp(-dot(p,p));}
void main(){
  vec2 p=(screen-.5)*size/scale+vec2(320,180);
  float n=fbm(p*.04,17u);
  float grain=fbm(floor(p*.21)*.33,44u);
  vec2 q=p+vec2(n*5.,grain*3.);
  float l=glow((p-vec2(156,189))/vec2(218,216));
  float r=glow((p-vec2(475,174))/vec2(141,193));
  float intensity=.018;
  bool floorTile=q.y>301.+.08*(q.x-320.);
  bool left=q.x<174.+.083*(q.y-166.);
  bool nearPillar=q.x>342.&&q.x<419.&&q.y<281.;
  if(floorTile||left||nearPillar||q.x>425.&&q.y>158.||q.x<221.&&q.y>241.){
    vec2 m=fract(q/vec2(53,58));
    float seam=smoothstep(0.,.12,min(m.x,m.y));
    intensity+=pow(grain,2.)*(.26+.52*seam)*(.6*l+r);
    if(floorTile)intensity+=.46*glow((p-vec2(255,317))/vec2(158,26));
    if(left&&q.y<128.)intensity*=.63;
  }
  // 高低不齐的卷须、背后漏光和左上的蛛网。
  for(int i=0;i<8;i++){
    float k=float(i);
    float x=i<4?35.+k*66.:434.+(k-4.)*33.;
    float y=i<4?71.+k*33.:31.+(k-4.)*15.;
    float tip=i<4?310.:167.;
    float dx=p.x-x-8.*sin(p.y*.081+k)-10.*sin(p.y*.15+k*5.);
    float plume=exp(-dx*dx/133.)*smoothstep(y-9.,y+15.,q.y)*(1.-smoothstep(tip-11.,tip+3.,q.y));
    intensity+=plume*grain*(i<4?.52:1.26);
  }
  intensity+=.69*glow((p-vec2(247,260))/vec2(56,64));
  vec2 uv=(p-vec2(3,33))/vec2(129,114);
  if(hasWeb&&all(greaterThan(uv,vec2(0)))&&all(lessThan(uv,vec2(1))))intensity+=texture2D(web,vec2(uv.x,1.-uv.y)).a*.13;
  intensity*=1.-.76*smoothstep(.54,1.16,length((p-vec2(320,180))/vec2(340,238)));
  float alpha=amount>=1.?1.:smoothstep(.0,.2,amount+.35*intensity-.94*n-.26*grain);
  gl_FragColor=vec4(pow(vec3(.072,.83,.85)*intensity+vec3(.001,.042,.047),vec3(2.2)),alpha);
}`;

export const dissolve = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float amount;
void main(){
  vec2 p=(screen-.5)*size;
  float marble=fbm(p*vec2(.035,.014),71u);
  float n=fbm(vec2(p.x*.063+marble*4.,p.y*.025),16u);
  float strata=abs(2.*fract((p.x+.53*p.y)/142.)-1.);
  if(.69*n+.12*strata<amount)discard;
  gl_FragColor=vec4(0.);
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
uniform float charge,alpha;
uniform bool rightHand;
void main(){
  vec2 p=screen*vec2(209.,59.);
  vec2 q=min(p,vec2(209,59)-p);
  vec2 origin=rightHand?vec2(29,30):vec2(8,31);
  vec2 b=min(p-origin,origin+vec2(173,19)-p);
  float edge=min(b.x,b.y);
  vec4 col=vec4(rightHand?vec3(.016,.013,.011):vec3(.001,.004,.005),.72);
  if(min(q.x,q.y)<1.)col=vec4(tone*.47,.55);
  if(edge>0.)col=vec4(vec3(.003),.7);
  if(edge>=0.&&edge<1.4)col=vec4(mix(tone,vec3(1),screen.x*.62),.97);
  if(edge>3.8&&p.x<origin.x+3.8+165.4*charge){
    vec3 fill=mix(tone*(rightHand?.85:.62),vec3(1.),smoothstep(.18,.77,screen.x));
    col=vec4(fill,1.);
  }
  gl_FragColor=vec4(col.rgb,col.a*alpha);
}`;
