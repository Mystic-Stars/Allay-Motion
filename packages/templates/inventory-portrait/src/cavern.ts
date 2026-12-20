import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 台后的紫色光从石壁转角往外衰减，顶板和左右墙的砖缝有各自的消失方向。
export const cavern = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float zoom,frame,cave,wall;
uniform vec3 light;
float bell(vec2 p){return exp(-dot(p,p));}
void main(){
  vec2 p=(screen-.5)*size/zoom;
  vec2 v=p+vec2(4,40);
  float x=abs(v.x),y=v.y;
  float side=sign(v.x);
  float roof=-48.-.49*max(0.,x-93.);
  vec2 uv=vec2((x-90.)/(1.+x*.0013),y*(1.-.001*x));
  if(y<roof) uv=vec2(v.x*.65,(y+64.)*1.7)/(1.-.003*y);
  float ash=fbm(floor(uv*.38)*.28,27u);
  vec2 blocks=uv/vec2(64,73);
  blocks.y+=side*.037;
  vec2 seam=abs(fract(blocks+.5)-.5);
  float coarse=.54+.36*rand2(ivec2(floor(blocks)),133u)+.34*ash;
  float bricks=smoothstep(.001,.055,min(seam.x,seam.y));
  float textureLevel=coarse*(.53+.47*bricks)*(.48+.52*smoothstep(.13,.84,ash));
  if(y>20.||y<roof){
    vec2 stone=vec2(uv.x+uv.y,uv.y-uv.x)*.075;
    float pattern=vnoise(stone,18u);
    textureLevel*=.24+pattern*.45+ash*.4;
  }
  float left=bell((v-vec2(-177,3))/vec2(145,98));
  float right=bell((v-vec2(175,10))/vec2(105,89));
  float center=bell((v-vec2(0,57))/vec2(94,101));
  float vignette=1.-smoothstep(.43,1.1,length(p/vec2(333.,213.)));
  vignette*=1.-smoothstep(32.,179.,p.y)*.79;
  float ceiling=bell((v-vec2(0,-87))/vec2(136,66));
  float halo=(.28*left+.53*right+.35*center+.36*ceiling)*vignette;
  halo*=1.-.66*bell((v-vec2(113,-58))/vec2(37,39));
  halo*=1.-.69*bell((v-vec2(-108,-41))/vec2(38,40));
  halo+=.42*bell((v-vec2(-60,-29))/vec2(23,91));
  float pool=bell((v-vec2(170,54))/vec2(68,103));
  halo+=.16*pool*vignette;
  vec3 col=light*vec3(1.,1.,1.23)*mix(textureLevel,.69,.28)*halo+vec3(.001,.0004,.003)*ash*vignette;
  vec2 dust=(p+vec2(frame*.1,frame*.21))/vec2(58,57);
  ivec2 tile=ivec2(floor(dust));
  float star=rand2(tile,116u);
  vec2 pt=(fract(dust)-.5)*vec2(16,23);
  col+=vec3(.33,.16,.34)*bell(pt)*step(.96,star)*vignette*(.6+.4*sin(star*80.+frame*.027));
  // 遮罩取镜头内坐标，洞壁纹理则随镜头拉远。右侧亮区早于左侧露出。
  vec2 pos=(screen-.5)*size;
  float edge=length((pos+vec2(0.,38.))/vec2(358.,244.));
  float rightLight=bell((pos-vec2(214.,-46.))/vec2(117.,102.));
  float leftLight=bell((pos-vec2(-157.,-36.))/vec2(91.,114.));
  float threshold=.25+.55*edge-.32*rightLight-.15*leftLight+.21*(ash-.5);
  threshold+=.055*max(0.,pos.y/180.);
  float a=smoothstep(-.155,.155,wall-min(.965,threshold));
  a=mix(a,1.,smoothstep(.83,1.,wall));
  gl_FragColor=vec4(col,a*smoothstep(0.,.18,cave));
}`;

export const wipe = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float amount;
void main(){
  vec2 p=(screen-.5)*size;
  float n=fbm(p*.074,16u);
  float head=exp(-dot(p*vec2(.015,0.)+vec2(0.,(p.y+110.)*.011),p*vec2(.015,0.)+vec2(0.,(p.y+110.)*.011)));
  float blade=exp(-pow(abs(p.y+.77*p.x-9.)/36.,2.))*step(abs(p.x),127.);
  float wood=smoothstep(85.,129.,p.y)*smoothstep(14.,109.,abs(p.x));
  // 只打散最早、最晚的一层碎边，其余亮暗交给合成后的深度与实际颜色判断。
  float value=.31*(n-.31)-.12*max(head,blade)-.09*wood;
  if(amount>0. && value<amount)discard;
  gl_FragColor=vec4(0.);
}`;
export const bloom = /* glsl */ `
varying vec2 screen;
uniform float reach;
void main(){
  vec2 p=screen-.5;
  float h=exp(-dot(p,p)*29.);
  gl_FragColor=vec4(.94,.082,.72,reach*h);
}`;
export const shadow = /* glsl */ `
varying vec2 screen;
void main(){gl_FragColor=vec4(.026,.001,.007,.77*(1.-smoothstep(.435,.51,length(screen-.5))));}`;

// 由透视深度还原设计坐标，分别处理真实模型上的主光、台面暖光和金属反射。
// 使用当前子帧的纹理亮度决定溶解顺序，暗色衣料先消失，高光比洞壁多留数帧。
export const finish = /* glsl */ `
uniform vec2 size,lens;
uniform vec3 subject;
uniform float exposure,lamp,skinLight;
uniform bool tintedBlade,tintedDesk;
vec4 post(vec2 uv) {
  vec4 scene=texture(sceneColor,uv);
  if(scene.a<=.00001)return vec4(0.);
  float d=texture(sceneDepth,uv).r;
  if(d>.99999)return scene;
  float z=1250.-lens.x/(1.-d*(1.-lens.x/lens.y));
  vec2 p=(uv-.5)*vec2(size.x,-size.y)+vec2(320.,180.);
  float width=subject.x;
  float rear=subject.y;
  float unit=pow(width/284.,.67);
  vec2 q=(p-vec2(323.5,subject.z))/unit;
  vec3 base=sqrt(clamp(scene.rgb/scene.a,0.,1.));
  float lum=dot(base,vec3(.25,.59,.16));
  vec3 col=base;
  if(z< -335. || (z< -120. && p.y<rear-1.)){
    float key=smoothstep(7.,25.,q.y)*(1.-smoothstep(109.,128.,q.y));
    float head=1.-smoothstep(44.,55.,abs(q.x));
    float side=smoothstep(42.,92.,abs(q.x));
    vec3 silver=vec3(.92,.94,.96)*(.77+.57*lum);
    silver=mix(silver,vec3(.12,.72,.83)*(.65+lum),smoothstep(.015,.14,base.b-base.r));
    vec3 cool=vec3(.08,.37,.41)*(.28+1.18*lum);
    cool+=vec3(.045,.15,.17)*side*lum;
    cool+=vec3(.4,.21,.39)*max(.0,lum-.42);
    vec3 lit=mix(cool,silver,head*key);
    // 外轮廓只取已有模型的背光边，避免给洞壁或透明区上色。
    vec2 delta=vec2(0.,1.4/size.y);
    float edge=step(.99999,texture(sceneDepth,uv+delta).r);
    lit+=vec3(.6,.19,.52)*edge;
    col=mix(base,lit,lamp*skinLight);
  }else if(z> -80. && p.y<rear+17.){
    if(tintedBlade){
      float shine=smoothstep(.19,.62,lum);
      vec3 metal=mix(vec3(.22,.14,.29),vec3(1.,.27,1.),shine);
      metal+=vec3(.5,.83,.39)*smoothstep(.46,.74,lum);
      vec3 grip=vec3(1.,.59,.18)*(.3+1.21*lum);
      float tip=smoothstep(.115,.225,(p.x-318.)/width);
      col=mix(base,mix(metal,grip,tip),lamp*.86);
    }
  }else if(tintedDesk){
    float rate=(p.y-rear)/width;
    float front=smoothstep(.10,.14,rate);
    float light=exp(-pow(abs(rate-.16)*8.,2.));
    vec3 table=base*mix(vec3(1.37,.83,.86),vec3(1.06,1.,.84),front);
    table+=light*base*vec3(.33,.29,.17);
    table+=vec3(.31,.15,.23)*(1.-smoothstep(0.,.018,rate));
    table*=1.-.39*smoothstep(.415,.496,abs(p.x-318.)/width);
    col=mix(base,table,lamp);
  }
  float level=dot(col,vec3(.25,.59,.16));
  float open=smoothstep(.0,.24,exposure);
  float value=.96-.74*level;
  float alpha=mix(smoothstep(value-.18,value+.13,exposure),1.,smoothstep(.79,1.,exposure));
  float floorLight=smoothstep(.1,.44,exposure)*smoothstep(.12,.64,level);
  alpha=max(alpha,floorLight*.56)*open;
  return vec4(clamp(col*col,0.,1.)*scene.a,scene.a)*alpha;
}`;
