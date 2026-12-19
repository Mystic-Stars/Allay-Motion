import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 台后的紫色光从石壁转角往外衰减，顶板和左右墙的砖缝有各自的消失方向。
export const cavern = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float zoom,frame,cave;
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
  float vignette=1.-smoothstep(.43,1.04,length(p/vec2(333.,225.)));
  float ceiling=bell((v-vec2(0,-87))/vec2(136,66));
  float halo=(.31*left+.52*right+.53*center+.45*ceiling)*vignette;
  halo*=1.-.66*bell((v-vec2(113,-58))/vec2(37,39));
  halo*=1.-.69*bell((v-vec2(-108,-41))/vec2(38,40));
  halo+=.65*bell((v-vec2(-60,-29))/vec2(23,91));
  vec3 col=light*vec3(1.,1.,1.18)*textureLevel*halo+vec3(.001,.0004,.003)*ash*vignette;
  vec2 dust=(p+vec2(frame*.1,frame*.21))/vec2(58,57);
  ivec2 tile=ivec2(floor(dust));
  float star=rand2(tile,116u);
  vec2 pt=(fract(dust)-.5)*vec2(16,23);
  col+=vec3(.33,.16,.34)*bell(pt)*step(.96,star)*vignette*(.6+.4*sin(star*80.+frame*.027));
  float edge=length((p+vec2(0.,35.))/vec2(355.,216.));
  float threshold=.52*edge+.31*(1.-min(1.,halo*2.))+.22*ash;
  float a=smoothstep(-.11,.11,cave*1.31-threshold);
  gl_FragColor=vec4(col,cave>=1.?1.:a);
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
  float value=.23+.68*n-.37*max(head,blade)-.22*wood;
  if(value<amount)discard;
  gl_FragColor=vec4(0.);
}`;
export const bloom = /* glsl */ `
varying vec2 screen;
uniform float reach;
void main(){
  vec2 p=screen-.5;
  float h=exp(-dot(p,p)*21.);
  gl_FragColor=vec4(.94,.082,.72,reach*h);
}`;
export const shadow = /* glsl */ `
varying vec2 screen;
void main(){gl_FragColor=vec4(.026,.001,.007,.65*(1.-smoothstep(.435,.51,length(screen-.5))));}`;
