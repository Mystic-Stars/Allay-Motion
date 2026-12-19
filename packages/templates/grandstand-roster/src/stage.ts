import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 对预乘画面整体开合，人物、文字和灯带共用同一条烟边。
export const wipe = /* glsl */ `
${GLSL_NOISE}
uniform vec2 size;
uniform vec3 tone;
uniform float frame,smoke,opacity;
vec4 post(vec2 uv){
  vec4 scene=texture(sceneColor,uv);
  vec2 p=(uv-.5)*vec2(1.,-1.)*size+vec2(320.,180.);
  if(smoke<=0.){
    float d=length((p-vec2(311.,24.))/vec2(310.,277.))-.07*(frame-1.);
    float reveal=mix(1.-smoothstep(.66,1.,d),1.,smoothstep(3.,13.,frame));
    return scene*(opacity*reveal);
  }
  vec2 q=(p+vec2(frame*.78,frame*1.15))*.022;
  float fuzz=(fbm(q,63u)-.5)*.31+(fbm(q*3.,83u)-.5)*.14;
  float edge=length((p-vec2(652.,119.))/vec2(585.,701.));
  edge=min(edge,length((p-vec2(15.,403.))/vec2(673.,583.)));
  edge=min(edge,length((p-vec2(259.,388.))/vec2(273.,503.))+.09);
  edge=min(edge,length((p-vec2(627.,430.))/vec2(362.,503.)));
  float k=edge-smoke*.98+fuzz;
  vec4 rim=mix(scene,vec4(vec3(.48),1.),.76*(1.-smoothstep(0.,.19,k)));
  vec4 roll=mix(scene,rim*smoothstep(-.06,.08,k),smoothstep(0.,.09,smoke));
  // 人物和标题先被卷走，最后几帧只留上沿的红光和两侧薄烟。
  float band=1.-smoothstep(0.,85.,abs(p.y)+fuzz*130.);
  float side=1.-smoothstep(0.,112.,abs(p.x)+fuzz*160.);
  float corner=1.-smoothstep(0.,96.,length(p-vec2(583.,0.))+fuzz*130.);
  vec3 tint=mix(vec3(.009),pow(tone,vec3(2.2)),.62*band*(1.-corner));
  vec4 trace=vec4(tint,1.)*clamp(.36*band+.32*side+.59*corner,0.,1.);
  return mix(roll,trace,smoothstep(.62,.84,smoke))*opacity;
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
  vec2 v=p+vec2(.41*p.y,0.);
  q+=rect(v,vec2(410,32),vec2(32,8))*.65;
  q+=rect(v,vec2(420,56),vec2(42,15))*.34;
  q+=rect(v,vec2(364,63),vec2(24,9))*.58;
  q+=rect(v,vec2(445,78),vec2(62,9))*.31;
  q+=rect(v,vec2(528,56),vec2(64,13))*.25;
  v=p-vec2(.76*p.y,0.);
  q+=rect(v,vec2(43,60),vec2(26,7))*.3;
  q+=rect(v,vec2(91,82),vec2(85,11))*.19;
  q+=rect(v,vec2(118,111),vec2(15,7))*.32;
  q+=rect(v,vec2(10,119),vec2(37,3))*.12;
  return q;
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float left=1.-smoothstep(155.+74.*light,275.+46.*light,abs(p.x-321.));
  float open=smoothstep(1.,39.,frame);
  float x=(p.x-319.)/(146.+119.*open);
  float y=(p.y-165.)/236.;
  float cut=smoothstep(179.,201.,p.y);
  float floorLight=exp(-max(0.,p.y-182.)/(32.+69.*open));
  float illumination=clamp(1.33-x*x-.53*y*y,0.,1.)*(1.-.84*smoothstep(258.,339.,p.y));
  illumination*=mix(1.,floorLight,cut);
  float peak=pool((p-vec2(387.,177.))/vec2(163.,106.))*light;
  peak+=.24*light*pool((p-vec2(411.,14.))/vec2(46.,38.));
  peak+=.24*pool((p-vec2(537.,182.))/vec2(15.,6.));
  vec2 cloud=p+vec2(0.,26.*exp(-frame*.038));
  float slab=strips(cloud)*left;
  float reflection=pool((p-vec2(372.,242.))/vec2(155.,41.))+.37*pool((p-vec2(149.,265.))/vec2(44.,16.));
  vec3 color=mix(vec3(.094),tone*.9,illumination);
  color=mix(color,vec3(1.,.91,.94),clamp((peak*.88+slab*.68)*illumination,0.,1.));
  color+=vec3(.17,.043,.063)*reflection*open;
  gl_FragColor=vec4(pow(color,vec3(2.2)),1.);
}`;
export const shadows = /* glsl */ `
varying vec2 screen;
uniform float amount;
void main(){gl_FragColor=vec4(vec3(.009),amount);}`;
export const reflected = /* glsl */ `
varying vec2 screen;
uniform float shine;
void main(){
  vec2 p=(screen-.5)*2.;
  float k=exp(-dot(p*vec2(2.2,1.6),p*vec2(2.2,1.6)));
  gl_FragColor=vec4(.87,.21,.35,k*shine);
}`;
export const dash = /* glsl */ `
varying vec2 screen;uniform float alpha;
void main(){vec2 d=(screen-.5)*vec2(2.,3.);gl_FragColor=vec4(1.,.84,.86,alpha*(1.-smoothstep(.15,1.,length(d))));}`;
