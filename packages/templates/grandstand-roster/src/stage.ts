import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 对预乘画面整体开合，人物、文字和灯带共用同一条烟边。
export const wipe = /* glsl */ `
${GLSL_NOISE}
uniform vec2 size;
uniform vec3 tone;
uniform float frame,smoke,opacity,aperture,smokeAge;
float bell(float x){return exp(-x*x);}
vec4 post(vec2 uv){
  vec4 scene=texture(sceneColor,uv);
  vec2 p=(uv-.5)*vec2(1.,-1.)*size+vec2(320.,180.);
  if(smoke<=0.){
    float d=length((p-vec2(308.,14.))*vec2(.94,1.));
    return scene*(opacity*(1.-smoothstep(aperture-59.,aperture+61.,d)));
  }
  vec2 q=p*.029+vec2(-.18,.26)*smokeAge;
  float eddy=fbm(q,63u)-.5, detail=fbm(2.8*q,83u)-.5;
  // 用气团到达的帧号表示边界。右下的缺口应比主光多留约五帧。
  float left=17.1-.051*p.y+2.5*bell((p.x-150.)/35.)-1.5*bell((p.x-87.)/46.);
  float middle=16.8-.046*p.y+.053*max(0.,p.x-290.);
  float bottom=mix(left,middle,smoothstep(154.,238.,p.x));
  float right=1.2+(640.-p.x)*.037+4.*bell(p.y/69.)+5.6*bell((p.y-322.)/68.);
  float d=min(bottom,right)-smokeAge+eddy*3.9+detail*1.55;
  float veil=smoothstep(-1.4,1.35,d);
  float trail=.17+.18*eddy+.23*detail;
  trail*=1.-smoothstep(.8,8.,-d);
  trail+=.19*bell(p.y/66.)+.17*bell(p.x/85.)+.11*bell((p.x-595.)/90.);
  float edge=clamp(trail,0.,.45);
  vec4 haze=mix(scene,vec4(vec3(.009),1.),smoothstep(11.,17.,smokeAge));
  // 尾帧的红光和烟雾留在上沿，人物不随残烟重新显影。
  haze.rgb+=.036*pow(tone,vec3(2.2))*bell(p.y/80.)*smoothstep(11.,16.,smokeAge);
  vec4 result=mix(haze*edge,scene,veil);
  return mix(scene,result,smoothstep(0.,.065,smoke))*opacity;
}`;
export const stage = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform float frame,light;
uniform vec3 tone;
float pool(vec2 p){return exp(-dot(p,p));}
float rect(vec2 p,vec2 center,vec2 halfSize){
  vec2 d=abs(p-center)-halfSize;
  return 1.-smoothstep(-.7,.7,max(d.x,d.y));
}
float strips(vec2 p){
  float q=0.;
  float distance=exp(-.035*frame);
  p.y+=22.*(1.-exp(-.07*frame))*exp(-.022*frame);
  vec2 v=p+vec2(.41*p.y,0.);
  q+=rect(v,vec2(410,32),vec2(32,8))*.65;
  q+=rect(v,vec2(420,56),vec2(42,15))*.34;
  q+=rect(v,vec2(364,63),vec2(24,9))*.58;
  q+=rect(v,vec2(445,78),vec2(62,9))*.31;
  q+=rect(v,vec2(499.+48.*distance,59),vec2(57,12))*.18;
  q+=rect(v,vec2(476.+74.*distance,106.),vec2(23.,6.))*.47;
  v=p-vec2(.76*p.y,0.);
  q+=rect(v,vec2(43,60),vec2(26,7))*.3;
  q+=rect(v,vec2(91.+40.*distance,83.),vec2(85,11))*.24;
  q+=rect(v,vec2(118,111),vec2(15,7))*.32;
  q+=rect(v,vec2(10,119),vec2(37,3))*.12;
  return q;
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float open=smoothstep(0.,42.,frame);
  float depth=smoothstep(62.,135.,frame);
  float cut=smoothstep(179.,200.,p.y);
  float peakX=mix(320.,374.,open);
  float y=p.y-187.;
  float radius=abs(p.x-319.)/(123.+148.*open-12.*depth);
  float spread=radius*radius+pow(abs(y)/283.,2.);
  float wall=1.-smoothstep(.22,1.32,spread);
  float ground=(1.-smoothstep(.07,1.08,spread))*(1.-smoothstep(2.,152.,y));
  float intensity=mix(wall,ground*(.33+.67*open),cut);
  intensity*=.44+.56*smoothstep(0.,12.,frame);
  float beam=pool((p-vec2(peakX,179.))/vec2(148.,84.));
  float reflection=pool((p-vec2(372.,231.))/vec2(117.,47.));
  float peak=mix(beam,reflection*.74,cut)*light;
  peak+=.3*light*pool((p-vec2(411.,14.))/vec2(46.,38.));
  peak+=.29*pool((p-vec2(537.,182.))/vec2(22.,7.))*open;
  vec2 cloud=p+vec2(0.,-21.*exp(-frame*.038));
  float slab=strips(cloud)*(1.-smoothstep(175.,290.,abs(p.x-321.)));
  // 在显示色中叠加灯雾，再按 sRGB 转线性。暗角应保留约 24 级灰。
  vec3 base=vec3(25.,23.,26.)/255.;
  vec3 lamp=tone*vec3(.9,.53,.87);
  vec3 color=mix(base,lamp,intensity);
  color=mix(color,vec3(1.,.91,.94),clamp(peak*(.88-.18*depth)*sqrt(intensity),0.,1.));
  color+=vec3(.11,.37,.36)*slab*max(.22,intensity);
  vec2 floorUV=vec2(p.x,358.-p.y*1.16);
  float stripsOnFloor=strips(floorUV)*smoothstep(195.,252.,p.y)*(1.-smoothstep(259.,310.,p.y));
  color+=vec3(.31,.024,.037)*stripsOnFloor*open;
  color=clamp(color,0.,1.);
  gl_FragColor=vec4(pow((color+.055)/1.055,vec3(2.4)),1.);
}`;
export const shadows = /* glsl */ `
varying vec2 screen;
uniform float amount;
void main(){gl_FragColor=vec4(vec3(.0097,.0082,.0103),1.-pow(1.-clamp(amount,0.,1.),2.2));}`;
export const reflected = /* glsl */ `
varying vec2 screen;
uniform float shine;
void main(){
  vec2 p=(screen-.5)*2.;
  p.x=abs(p.x)-.22;
  float k=exp(-dot(p*vec2(3.8,1.7),p*vec2(3.8,1.7)));
  gl_FragColor=vec4(.87,.21,.35,k*shine);
}`;
export const dash = /* glsl */ `
varying vec2 screen;uniform float alpha;
void main(){vec2 d=(screen-.5)*vec2(2.,3.);gl_FragColor=vec4(1.,.84,.86,alpha*(1.-smoothstep(.15,1.,length(d))));}`;
