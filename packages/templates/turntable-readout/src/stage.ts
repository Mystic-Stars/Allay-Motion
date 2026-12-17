export const VERTEX = /* glsl */ `
varying vec2 uv0;
void main(){
  uv0=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

// 交错的菱形网。片头沿径向露出，片尾每一列的孔径由横坐标决定。
const WIPE = /* glsl */ `
varying vec2 uv0;
uniform vec2 canvas;
uniform float front, leave, centerHole, spread;
float diamonds(){
  float pitch=mix(130.,120.,leave);
  vec2 p=(uv0-.5)*canvas+vec2(480.,270.);
  vec2 q=p-mix(vec2(489.,44.),vec2(90.,30.),leave);
  vec2 cell=mod(q+.5*pitch,pitch)-.5*pitch;
  float d=abs(cell.x)+abs(cell.y);
  float edge=min(d,pitch-d);
  vec2 delta=(uv0*vec2(960.,540.)-vec2(489.,-21.))/390.;
  float radius=centerHole+spread*dot(delta,delta);
  float amount=front-uv0.x*960.-30.*(1.-abs(uv0.y*2.-1.));
  float exitRadius=max(0.,amount)*(.077+.000044*max(amount,0.));
  return edge-mix(radius,exitRadius,leave);
}`;
export const MASK = /* glsl */ `${WIPE}
void main(){
  if(diamonds()>0.) discard;
  gl_FragColor=vec4(0.);
}`;

export const ROOM = /* glsl */ `${WIPE}
uniform float horizon, progress, clockFrame;
uniform vec2 origin, exhibit, copyOrigin;
uniform float frameScale;
float glow(vec2 v,vec2 s){ vec2 d=v/s; return exp(-dot(d,d)); }
float box(vec2 p,vec2 center,vec2 size){
  vec2 d=abs(p-center)-size;
  return max(d.x,d.y);
}
float grid(vec2 p,vec2 width){
  vec2 d=abs(fract(p+.5)-.5)/width;
  return 1.-smoothstep(.3,1.1,min(d.x,d.y));
}
// 大字用直线笔画构成，文字填充和细外沿分别着色。
float monogram(vec2 p){
  // 两端的 T 共用字形。中间的 E 左侧是整根竖笔，X 的上下端各有一个台阶。
  vec2 outer=vec2(abs(p.x)-277.,p.y);
  float t=min(box(outer,vec2(0.,-86.),vec2(76.,22.)),box(outer,vec2(0.,11.),vec2(33.,97.)));
  vec2 e=p+vec2(92.,0.);
  float stem=box(e,vec2(-43.,0.),vec2(32.,108.));
  float bars=min(box(abs(e),vec2(0.,86.),vec2(75.,22.)),box(e,vec2(-11.,0.),vec2(64.,22.)));
  vec2 q=abs(p-vec2(92.,0.));
  float ends=box(q,vec2(43.,75.),vec2(32.,33.));
  float joint=min(box(q,vec2(0.,32.),vec2(53.,11.)),box(q,vec2(0.,0.),vec2(32.,44.)));
  return min(min(t,min(stem,bars)),min(ends,joint));
}
vec3 wall(vec2 p){
  float pitch=68.4+5.6*(1.-smoothstep(74.,137.,clockFrame));
  vec2 q=(p-vec2(480.,270.))/pitch;
  float lines=grid(q,vec2(.028));
  vec3 c=vec3(15.,.6,1.)+vec3(26.,1.,2.)*glow(p-vec2(258.,40.),vec2(355.,186.));
  c+=vec3(20.,2.,4.)*glow(p-vec2(480.,265.),vec2(321.,205.));
  c+=vec3(29.,4.,6.)*lines*glow(p-vec2(489.,265.),vec2(401.,229.));
  vec2 letter=(p-vec2(481.,254.))*68.4/pitch;
  letter.y+=(1.-smoothstep(88.,136.,clockFrame))*(5.+.016*letter.x);
  float d=monogram(letter);
  float lit=smoothstep(18.,38.,clockFrame)*mix(.34,1.,glow(p-vec2(413.,241.),vec2(419.,219.)));
  c+=lit*(vec3(19.,9.,10.)*(1.-smoothstep(-2.,1.,d))+vec3(23.,16.,16.)*(1.-smoothstep(0.,2.,abs(d))));
  vec2 panel=p-copyOrigin;
  c+=vec3(39.,4.,5.)*glow(p-vec2(32.,24.),vec2(87.,101.));
  c+=vec3(11.,1.,1.)*glow(p-vec2(945.,416.),vec2(132.,79.));
  c+=progress*vec3(75.,3.,4.)*glow(panel-vec2(215.,13.),vec2(172.,57.));
  c+=progress*vec3(46.,37.,39.)*glow(panel-vec2(153.,151.),vec2(174.,112.));
  c+=progress*vec3(19.,10.,11.)*glow(panel-vec2(30.,150.),vec2(92.,84.));
  c+=progress*vec3(13.,9.,10.)*glow(panel-vec2(147.,104.),vec2(34.,48.));
  c+=progress*vec3(12.,3.,4.)*glow(panel-vec2(231.,180.),vec2(39.,65.));
  c+=progress*vec3(28.,19.,19.)*glow(panel-vec2(254.,190.),vec2(59.,94.));
  c+=progress*vec3(29.,13.,5.)*glow(panel-vec2(54.,104.),vec2(54.,64.));
  vec2 v=p-exhibit;
  float reveal=smoothstep(32.,49.,clockFrame);
  c+=reveal*vec3(99.,8.,13.)*glow(v-vec2(56.,-176.),vec2(75.,87.));
  c+=reveal*vec3(54.,6.,12.)*glow(vec2(v.x+.29*v.y,v.y),vec2(70.,228.));
  c+=vec3(22.,6.,7.)*glow(p-vec2(610.,71.),vec2(173.,106.))*progress;
  c+=vec3(20.,8.,9.)*glow(p-vec2(720.,323.),vec2(68.,59.))*(1.-progress);
  float rim=abs(box(p,origin,vec2(179.)*frameScale));
  c+=smoothstep(28.,54.,clockFrame)*vec3(46.,40.,41.)*exp(-rim/16.);
  c+=vec3(12.,7.,8.)*glow(p-origin,vec2(251.,183.));
  return c;
}
vec3 floorColor(vec2 p){
  float y=p.y-horizon;
  float perspective=1.+y/174.;
  vec2 uv=vec2((p.x-480.)/(65.*perspective),y/(7.02*perspective));
  float vertical=1.-smoothstep(.009,.025,abs(fract(uv.x+.5)-.5));
  float horizontal=1.-smoothstep(.004,.053,abs(fract(uv.y+.5)-.5));
  float fade=glow(p-vec2(480.,horizon+60.),vec2(372.,146.));
  vec3 c=vec3(3.,.3,3.)+vec3(63.,56.,61.)*max(vertical,.46*horizontal)*fade;
  // 地板的倒影沿纵深压缩。边框、物品和三行字随各自的位置及入场时刻移动。
  vec2 v=p-exhibit;
  c+=smoothstep(31.,52.,clockFrame)*vec3(71.,5.,10.)*glow(vec2(v.x+.30*(220.-y),y-50.),vec2(82.,85.));
  float side=abs(abs(p.x-480.-(origin.x-480.)*perspective)-179.*frameScale*perspective);
  c+=smoothstep(27.,43.,clockFrame)*vec3(35.,27.,29.)*exp(-side/12.-y/133.);
  c+=smoothstep(32.,55.,clockFrame)*vec3(35.,4.,5.)*glow(vec2(v.x-56.,y-72.),vec2(97.,62.));
  float across=p.x-copyOrigin.x;
  for(int i=0;i<3;i++){
    float row=float(i);
    float start=i==0?114.:i==1?137.:163.;
    float strength=smoothstep(start,start+17.,clockFrame);
    float smear=.68+.19*cos(across*.048+row)+.14*cos(across*.102-row)+.11*cos(across*.184+row);
    c+=strength*smear*vec3(63.,50.,51.)*glow(vec2(across-179.-y*.7,y-47.+row*19.),vec2(148.,8.));
    vec3 tint=i==0?vec3(52.,22.,6.):i==1?vec3(23.,27.,11.):vec3(19.,22.,32.);
    c+=strength*tint*glow(vec2(across-43.-y*.4,y-47.+row*19.),vec2(23.,7.));
  }
  float name=glow(vec2(across-72.,y-71.),vec2(106.,9.));
  name+=glow(vec2(across-232.,y-82.),vec2(54.,9.));
  name+=glow(vec2(across-320.,y-68.),vec2(92.,10.));
  c+=progress*vec3(67.,14.,20.)*name*(.94+.14*cos(across*.035)+.08*cos(across*.12));
  c+=progress*vec3(14.,3.,2.)*glow(vec2(across-110.,y-40.),vec2(52.,26.));
  return c;
}
void main(){
  if(diamonds()<=0.) discard;
  vec2 p=(uv0-.5)*canvas+vec2(480.,270.);
  vec3 c=p.y<horizon?wall(p):floorColor(p);
  c*=1.-.44*smoothstep(.84,1.42,length((uv0-.5)*2.));
  c=clamp(c/255.,0.,1.);
  c=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
