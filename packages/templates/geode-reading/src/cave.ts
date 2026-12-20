// 遮罩按输出画幅取格。洞窟、光晕和三维物体共用深度遮罩。
export const VERTEX = /* glsl */ `
varying vec2 screen;
void main(){
  screen=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
export const MASK = /* glsl */ `
varying vec2 screen;
uniform float radius,aperture;
void main(){
  vec2 q=(floor(screen*85.)-vec2(41.5))*vec2(15.05882,8.47059);
  q*=555./max(.001,radius);
  // 左尖在中线之上，右尖稍低，四边向内收。
  vec2 edges=vec2(17.);
  edges=mix(edges,vec2(-137.,137.),clamp((q.y+587.)/235.,0.,1.));
  edges=mix(edges,vec2(-196.,194.),clamp((q.y+352.)/107.,0.,1.));
  edges=mix(edges,vec2(-308.,263.),clamp((q.y+245.)/65.,0.,1.));
  edges=mix(edges,vec2(-593.,480.),clamp((q.y+180.)/135.,0.,1.));
  edges=mix(edges,vec2(-517.,587.),clamp((q.y+45.)/50.,0.,1.));
  edges=mix(edges,vec2(-207.,202.),clamp((q.y-5.)/185.,0.,1.));
  edges=mix(edges,vec2(-132.,88.),clamp((q.y-190.)/168.,0.,1.));
  edges=mix(edges,vec2(-37.),clamp((q.y-358.)/196.,0.,1.));
  vec2 p=(screen-.5)*vec2(1280.,720.);
  vec2 tile=abs(mod(vec2(p.x+p.y,p.x-p.y),182.)-91.);
  // 第二圈以外的孔先连在一起，中心四孔保留到扫光划过。
  float ring=floor(length(p)/91.);
  float extra=ring<1.?0.:ring<2.?3.:ring<3.?8.:ring<4.?15.:21.;
  if(q.x>edges.x&&q.x<edges.y&&max(tile.x,tile.y)<=aperture+extra*smoothstep(20.,35.,aperture))discard;
  gl_FragColor=vec4(0.);
}`;
const OUTPUT = /* glsl */ `
vec3 linearRGB(vec3 c){
  c=clamp(c/255.,0.,1.);
  return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}`;
export const CAVE = /* glsl */ `
varying vec2 screen;
uniform vec3 tint;
uniform float frame;
${OUTPUT}
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float rock(vec2 p){
  vec2 i=floor(p),u=smoothstep(vec2(.29),vec2(.71),fract(p));
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
}
float ledge(vec2 p,vec2 size){
  vec2 d=abs(p)-size;
  return 1.-smoothstep(-9.,9.,max(d.x,d.y));
}
float porous(vec2 p,vec2 pitch){
  vec2 q=p/pitch+.45;
  float r=length(fract(q)-.5);
  float edge=.26+.11*rock(floor(q));
  return .12+1.14*smoothstep(edge-.17,edge+.16,r)+.19*rock(p/19.);
}
void main(){
  vec2 p=(screen-.5)*vec2(1280.,720.);
  float push=smoothstep(408.,430.,frame);
  p*=1.-.14*push;
  p+=vec2(640.+15.*sin(frame*.009),360.+13.*cos(frame*.012));
  // 镜头沿石阶横移，远处岩柱的视差更小。柱间负形和右侧背光裂口各自投影。
  float pan=1.-smoothstep(66.,212.,frame);
  vec2 farWall=p-vec2(145.,-15.)*pan;
  float x=farWall.x+.085*farWall.y;
  float wall=.19+.23*rock(farWall/vec2(108.,151.))+.09*rock(p/37.);
  float pillar=rock(vec2(x/59.,farWall.y/205.));
  wall+=.38*pillar-.16*ledge(farWall-vec2(728.,91.),vec2(181.,159.));
  wall+=.28*ledge(farWall-vec2(208.,54.),vec2(89.,86.));
  wall+=.34*ledge(farWall-vec2(26.,32.),vec2(74.,102.));
  wall-=.23*ledge(farWall-vec2(244.,128.),vec2(27.,86.));
  float fissure=x-990.+22.*rock(farWall/66.);
  wall+=.84*exp(-abs(fissure)/19.)*(.19+rock(p/29.));
  wall+=.42*ledge(p-vec2(1178.,492.),vec2(38.,155.))*(.3+rock(p/34.));
  // 台阶分出踏面、立面和边缘的斜切亮带，保留两侧断裂的石块。
  vec2 stair=vec2(p.x-229.*pan,p.y+.37*p.x-104.*pan);
  vec2 courses=vec2(stair.x/104.,stair.y/64.);
  float stairs=ledge(stair-vec2(36.,216.),vec2(108.,188.));
  float tread=1.-smoothstep(.07,.33,abs(fract(courses.y)-.28));
  float riser=.23+.27*rock(courses)+.34*rock(stair/28.);
  wall=mix(wall,riser+tread*(.22+.33*rock(stair/47.)),stairs);
  vec2 floorUV=vec2(.83*p.x+.81*p.y,p.y-.43*p.x);
  float ground=smoothstep(318.,518.,p.y+.19*(p.x-400.));
  float paving=.16+.28*rock(floorUV/vec2(148.,77.))+.17*rock(floorUV/32.);
  float path=1.-smoothstep(28.,122.,abs(p.x+1.14*p.y-929.+pan*226.));
  paving+=path*(.21+.53*rock(floorUV/30.));
  wall=mix(wall,paving,ground*.94);
  // 多孔岩块的顶面和侧面在棱线上换向，随镜头向左退出画面。
  vec2 near=p-vec2(-154.+286.*pan,605.-48.*pan);
  // 顶面和立面分别投影孔口，棱线只混合亮度，避免插值纹理坐标造成黑色细纹。
  near+=vec2(13.*(rock(p/57.)-.5),10.*(rock(p/41.)-.5));
  vec2 cap=vec2(near.x*.57+near.y,near.y-near.x*.57);
  vec2 flank=vec2(abs(near.x),near.y+.57*abs(near.x)-77.);
  float stone=ledge(cap,vec2(78.,75.));
  float side=ledge(flank-vec2(0.,46.),vec2(112.,51.));
  float crest=porous(cap,vec2(49.,52.));
  float face=porous(flank,vec2(57.,54.));
  float ore=mix(face,crest*.68,stone)*(.65+.53*rock(p/27.));
  // 顶面中央凹孔较暗，靠近画面底部的立面接到地面反光。
  ore*=1.-.51*stone*exp(-length(near/vec2(42.,36.)));
  wall=mix(wall,ore,max(stone,side)*.87);
  wall+=.82*exp(-length((near-vec2(-30.,131.))/vec2(159.,89.)));
  wall+=.37*pan*smoothstep(57.,155.,near.y)*(1.-smoothstep(110.,194.,abs(near.x)));
  wall+=.29*exp(-length((p-vec2(130.,579.))/vec2(286.,172.)));
  // 近处岩脊在下板后方仍受反射光照亮。孔洞沿右缘延伸到板外。
  vec2 crack=p-vec2(1162.,571.);
  float vein=exp(-abs(crack.x+.24*crack.y+26.*rock(p/79.))/32.);
  float veinLight=smoothstep(383.,551.,p.y)*(1.-smoothstep(611.,745.,p.y));
  wall+=vein*veinLight*(.4+.95*rock(p/41.));
  wall+=smoothstep(1197.,1261.,p.x)*smoothstep(249.,515.,p.y)*(.09+.69*rock(floorUV/38.));
  wall+=.24*exp(-length((p-vec2(298.,109.))/vec2(101.,67.)));
  wall+=.15*exp(-length(p/146.));
  wall-=.33*exp(-length((p-vec2(232.,639.))/vec2(123.,97.)));
  wall-=.21*exp(-length((p-vec2(923.,29.))/vec2(77.,68.)));
  wall+=.18*exp(-length((p-vec2(611.,690.))/vec2(121.,62.)));
  wall+=.13*(rock(p/17.)-.5)+.051*(rock(p/10.)-.5);
  // 阅读阶段上框背后保留暗槽，压住月牙状石脊在正文左侧的反光。
  float reading=smoothstep(156.,205.,frame)*(1.-smoothstep(406.,424.,frame));
  wall-=reading*(.17*exp(-length((p-vec2(584.,44.))/vec2(175.,80.)))
                +.32*exp(-length((p-vec2(380.,530.))/vec2(115.,114.))));
  wall*=1.-.16*smoothstep(.37,.83,length(screen-.5));
  vec3 c=tint*max(.06,wall)+vec3(1.,0.,3.);
  gl_FragColor=vec4(linearRGB(c),1.);
  #include <colorspace_fragment>
}`;
// 边框、标题和徽记的散射光落在面板上，文字本身仍是锐利的像素边。
export const PANEL_LIGHT = /* glsl */ `
varying vec2 screen;
uniform float border, reveal, icons;
float halo(vec2 p,vec2 size){
  vec2 d=p/size;
  return exp(-dot(d,d));
}
void main(){
  vec2 p=screen*vec2(858.,320.)-vec2(69.,115.);
  vec2 edge=abs(p-vec2(360.,44.5))-vec2(395.,122.5);
  float d=abs(max(edge.x,edge.y));
  float glow=border*(.055*exp(-d*.34)+.021*exp(-d*.093));
  glow+=reveal*(.071*halo(p-vec2(214.,30.),vec2(204.,55.))+.047*halo(p-vec2(99.,-32.),vec2(105.,22.)));
  glow+=icons*(.29*halo(p-vec2(635.,-15.),vec2(25.,36.))+.31*halo(p-vec2(574.,43.),vec2(24.,32.))
    +.28*halo(p-vec2(686.,43.),vec2(24.,32.))+.22*halo(p-vec2(635.,103.),vec2(30.,30.)));
  gl_FragColor=vec4(.47,0.,.86,glow);
  #include <colorspace_fragment>
}`;
export const GLINT = /* glsl */ `
varying vec2 screen;
uniform float frame;
void main(){
  vec2 p=(screen-.5)*vec2(1280.,720.);
  vec2 d=abs(vec2(p.x+p.y,p.x-p.y));
  float r=length(p);
  float width=2.7*(1.-smoothstep(0.,210.,r));
  float stroke=min(min(d.x,d.y),min(abs(d.x-182.),abs(d.y-182.)));
  float alpha=(1.-smoothstep(width,width+1.,stroke))*(1.-smoothstep(140.,224.,r));
  alpha*=smoothstep(5.,11.,frame)*(1.-smoothstep(12.,19.,frame));
  gl_FragColor=vec4(1.,.98,1.,alpha);
  #include <colorspace_fragment>
}`;
export const HALO = /* glsl */ `
varying vec2 screen;
uniform vec3 color;
uniform float power;
void main(){
  vec2 p=screen-.5;
  float a=exp(-15.*dot(p,p))*(1.-smoothstep(.39,.5,length(p)));
  gl_FragColor=vec4(color,a*power);
  #include <colorspace_fragment>
}`;
