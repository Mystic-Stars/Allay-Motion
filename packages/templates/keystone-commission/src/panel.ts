import { BEAM, STAR_INSET } from './layout';
import { GLSL_NOISE } from '../../_lib/src/shader-kit';

export const panel = `
${GLSL_NOISE}
varying vec2 vUv;
uniform float frame,fit,edge,open,rank,opacity,start,end,flash;
uniform vec2 uStage;
uniform vec3 accent,base;

float bell(float d,float w){float u=d/w;return exp(-u*u);}
float crossStar(vec2 p){
  vec2 a=abs(p);
  return max(a.x,a.y)+${STAR_INSET}*min(a.x,a.y);
}
float sigil(vec2 p,float id){
  // 每个符号由横竖折笔、斜笔和短划组合，圆环和下方的符号行共用。
  float k=rand1(int(id),86u);
  if(k<.15)return 0.;
  p.x*=k>.5?1.:-1.;
  float a=max(abs(p.x+1.)-.46,abs(p.y)-2.8);
  float b=max(abs(p.y+.3*p.x-1.)-.55,abs(p.x)-1.92);
  float c=max(abs(p.x+.54*p.y)-.57,abs(p.y)-2.55);
  float d=min(k<.48?a:c,b);
  if(k>.78)d=min(d,max(abs(p.y+2.)-.45,abs(p.x)-2.));
  return 1.-smoothstep(-.24,.35,d);
}
vec3 surface(vec2 p){
  float cloud=fbm(p*.048,82u);
  // 主斜带过 (158,43)、(212,79)，右上有第二片逆向光，左下还有一段红色反光。
  float band=p.x-${BEAM.slope}*p.y-${BEAM.origin.toFixed(1)};
  float strength=.07+.69*smoothstep(0.,98.,p.y);
  float light=bell(band,${BEAM.width.toFixed(1)})*strength*(.64+.52*cloud);
  light+=bell(band+202.,34.)*(.07+.75*smoothstep(44.,112.,p.y));
  light+=bell(p.x+.47*p.y-309.,28.)*.43*bell(p.y-39.,25.);
  light+=bell(p.x-45.,55.)*bell(p.y,21.)*.23;
  vec3 c=base*(.83+.37*cloud)+accent*(light+.004*cloud);
  vec2 v=p-vec2(45.5,55.);
  float star=crossStar(v);
  float theta=atan(v.y,v.x+.0001);
  vec2 arc=vec2(fract(theta*5.73+.5)*8.-4.,length(v)-46.);
  float symbols=sigil(arc,floor(theta*5.73+.5));
  c+=accent*(.10*bell(star-37.,9.)+.19*bell(star-40.,1.8));
  c+=vec3(.39,.055,.16)*symbols*(.56+.44*sin(theta*7.));
  c=mix(c,vec3(.99,.74,.82),.84*bell(star-49.,.83));
  c+=accent*.026*bell(p.x-171.,60.)*bell(p.y-20.,13.);
  float beam=bell(p.x-162.,22.)+.83*bell(p.x-204.,11.)+.61*bell(p.x-127.,11.);
  c+=vec3(.89,.70,.83)*beam*bell(p.y-39.6-.011*(160.-p.x),.68);
  float tick=floor((p.x-103.)/5.5);
  if(tick>=0.&&tick<21.){
    vec2 q=vec2(mod(p.x-103.,5.5)-2.75,p.y-92.);
    float fade=1.-.73*smoothstep(167.,220.,p.x);
    c+=accent*vec3(.76,.43,.29)*fade*sigil(q,tick+42.)*smoothstep(32.,59.,frame-1.6*tick);
  }
  // 首尾两颗依次到位，中间三颗在第 30–52 帧从细芯长成四尖星。
  float i=floor((p.x-225.)/11.7);
  if(i>=0.&&i<rank){
    float on=smoothstep(20.+6.4*i,33.+6.4*i,frame);
    if(i==0.)on=smoothstep(56.,72.,frame);
    vec2 a=vec2(p.x-231.-11.7*i,p.y-92.);
    float r=crossStar(a);
    c+=accent*on*(.055*bell(r,6.)+.95*(1.-smoothstep(4.8*on-.55,4.8*on+.55,r)));
    c+=vec3(.11,.061,.014)*on*bell(r,2.4);
  }
  return c;
}
void main(){
  vec2 xy=vec2(vUv.x,1.-vUv.y)*uStage/fit;
  vec2 p=xy-vec2(edge,12.);
  vec2 q=abs(p-vec2(147.5,54.))-vec2(140.5,47.);
  float d=length(max(q,vec2(0.)))+min(max(q.x,q.y),0.)-7.;
  if((d>4.&&(flash<=0.||abs(xy.y-120.)>3.||xy.x>end+1.))||opacity<=0.)discard;
  vec3 c=surface(p);
  float alpha=open*(1.-smoothstep(-.5,.5,d));
  // 绕框的高光每约 96 帧走一段，沿上边向右、下边向左。起始的银线单独扫过。
  float top=p.y<54.?1.:0.;
  float distX=min(p.x,295.-p.x),distY=min(p.y,108.-p.y);
  float along=mix(402.-p.x,p.x,top);
  if(distX<distY)along=p.x<147.5?-p.y:295.+p.y;
  float phase=(along-22.-(frame-55.)*1.382)*.04725;
  float shine=.025+.975*pow(.5+.5*cos(phase),1.34);
  float at=p.y>102.?17.+.016*p.x:p.y<6.?20.+.021*p.x:25.+.12*(108.-p.y);
  float rim=shine*smoothstep(at,at+1.3,frame);
  float u=clamp((xy.x-start)/max(1.,end-start),0.,1.);
  float sweep=flash*(.18+.82*bell(u-(frame<11.?.29:.6),.34));
  sweep*=smoothstep(start-1.,start+1.,xy.x)*(1.-smoothstep(end-1.,end+1.,xy.x));
  sweep*=bell(xy.y-119.8,.89);
  float edgeLight=max(sweep,rim*bell(d+.11,.79));
  float haze=rim*.055*bell(d,2.55);
  float cover=min(1.,edgeLight+haze);
  // 银光可以先于底板出现，边外的衰减也保持透明。
  float a=cover+alpha*(1.-cover);
  if(a<=.0001)discard;
  vec3 rgb=(vec3(1.,.945,.968)*cover+c*alpha*(1.-cover))/a;
  gl_FragColor=vec4(rgb,a*opacity);
  #include <colorspace_fragment>
}`;
