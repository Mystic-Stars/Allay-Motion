export const VERTEX = /* glsl */ `
varying vec2 screen;
void main(){
  screen=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

// 台阶以画幅等分，先取格心再测距离，保持进入和离开的轮廓不随快门抖动。
const WIPE = /* glsl */ `
varying vec2 screen;
uniform float radius, leave;
bool covered(){
  vec2 cell=(floor(screen*40.)+.5)*vec2(24.,13.5);
  if(leave>.5) return distance(cell,vec2(473.,268.))>=radius;
  return distance(cell,vec2(-770.,1120.))<radius;
}`;
export const MASK = /* glsl */ `${WIPE}
void main(){
  if(covered()) discard;
  gl_FragColor=vec4(0.);
}`;

export const FOREST = /* glsl */ `${WIPE}
uniform vec2 extent;
float grain(vec2 xy){
  vec3 v=fract(vec3(xy.xyx)*vec3(.1031,.103,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float block(vec2 p, vec2 center, vec2 halfSize){
  vec2 q=abs(p-center)-halfSize;
  return 1.-smoothstep(-.6,.6,max(q.x,q.y));
}
float crownDistance(vec2 p,vec2 center,vec2 size){
  vec2 q=(p-center)/size;
  return dot(q,q);
}
vec3 grove(vec2 p){
  float fine=grain(floor(p/2.));
  float rough=grain(floor(p/6.));
  float fringe=.42*fine+.34*rough+.24*grain(floor(p/14.));
  // 天光从两片高低不同的树冠间漏下来。树梢边缘留出细碎空隙。
  float crown=min(crownDistance(p,vec2(187.,164.),vec2(164.,95.)),crownDistance(p,vec2(270.,146.),vec2(108.,106.)));
  crown=min(crown,crownDistance(p,vec2(89.,157.),vec2(67.,85.)));
  crown=min(crown,crownDistance(p,vec2(545.,188.),vec2(91.,79.)));
  crown=min(crown,crownDistance(p,vec2(730.,211.),vec2(143.,92.)));
  crown=min(crown,crownDistance(p,vec2(930.,75.),vec2(89.,122.)));
  float leaves=1.-smoothstep(.86,1.03,crown+.94*(fringe-.5));
  float sky=(1.-smoothstep(125.,185.,p.y))*(1.-leaves);
  sky*=smoothstep(61.,89.,p.x+.18*p.y);
  float opening=1.-smoothstep(0.,1.,crownDistance(p,vec2(432.,96.),vec2(106.,119.)));
  vec3 c=vec3(20.7,31.7,11.1)+sky*vec3(8.,8.2,7.6);
  c+=vec3(2.,.9,1.2)*leaves*fringe+vec3(2.,3.,2.)*opening;
  c+=vec3(3.5,4.,3.)*(1.-smoothstep(0.,13.,p.y));
  c+=vec3(3.,4.,2.)*block(p,vec2(423.,231.),vec2(8.,97.));
  // 中景枝干、林下横梁和台阶，右侧远景留一条向下延伸的暗河。
  float bark=block(p,vec2(264.,276.),vec2(26.,109.))+block(p,vec2(355.,275.),vec2(13.,79.));
  bark+=block(p,vec2(355.,259.),vec2(78.,20.))+block(p,vec2(326.,338.),vec2(38.,25.));
  bark+=block(p,vec2(606.,259.),vec2(22.,97.))+block(p,vec2(711.,243.),vec2(33.,127.));
  c+=min(1.,bark)*vec3(2.5,.8,1.5)*(.36+.8*rough);
  float bank=block(p,vec2(80.,415.),vec2(81.,35.))+block(p,vec2(347.,382.),vec2(88.,43.));
  bank+=block(p,vec2(405.,329.),vec2(37.,35.))+block(p,vec2(55.,326.),vec2(31.,59.));
  bank+=block(p,vec2(727.,344.),vec2(196.,39.));
  c+=min(1.,bank)*vec3(4.,1.7,3.7)*(.44+fringe);
  float river=block(vec2(p.x,p.y-p.x*.19),vec2(714.,294.),vec2(108.,39.));
  c+=river*vec3(1.,.6,7.)*(.62+.58*rough);
  vec2 tree=floor(p/vec2(7.,13.));
  float trunks=step(800.,p.x)*step(301.+grain(tree.xx)*63.,p.y)*step(p.y,457.+grain(tree.xx)*69.);
  c+=trunks*(grain(tree.xx)*.7+.3*rough)*vec3(11.,6.,11.);
  c+=block(vec2(p.x,p.y-p.x*.19),vec2(756.,327.),vec2(63.,5.))*vec3(6.,4.,3.);
  return c;
}
// 两道斜光的台阶高度不等，分别用格子行号查左右边。
vec3 beams(vec2 p){
  vec2 g=floor(p/vec2(24.,13.5));
  float y=g.y;
  float a=step(6.,y)+step(9.,y)+step(13.,y)+step(17.,y)+step(21.,y)+step(27.,y)+step(30.,y)+step(33.,y)+step(35.,y)+step(38.,y);
  float b=4.+step(1.,y)+step(6.,y)+step(11.,y)+step(16.,y)+step(21.,y)+step(25.,y)+step(27.,y)+step(30.,y)+step(33.,y)+step(35.,y)+step(38.,y);
  float u=13.+step(1.,y)+step(2.,y)+step(4.,y)+step(7.,y)+step(13.,y)+step(19.,y)+step(28.,y)+step(33.,y)+step(39.,y);
  float v=20.-step(2.,y)+step(7.,y)+step(14.,y)+step(19.,y)+step(23.,y)+step(31.,y);
  return vec3(10.,19.,1.)*step(a,g.x)*(1.-step(b,g.x))+vec3(18.,36.,5.)*step(u,g.x)*(1.-step(v,g.x));
}
void main(){
  if(!covered()) discard;
  // 窄画幅仍让两道斜光贯穿上下，折角则相对实际画布定位。
  vec2 p=screen*vec2(960.,540.);
  vec3 c=grove(p)+beams(p);
  vec2 corner=min(screen,1.-screen)*extent;
  float bracket=max(block(corner,vec2(73.,27.5),vec2(37.5,5.)),block(corner,vec2(40.7,60.),vec2(4.8,37.5)));
  float shine=1.-smoothstep(55.,90.,abs(corner.x-58.)+abs(corner.y-33.));
  c+=bracket*(vec3(18.,30.,9.)+vec3(4.,5.,2.)*shine);
  c+=bracket*vec3(19.,27.,17.)*smoothstep(68.,81.,p.x)*(1.-smoothstep(97.,116.,p.x))*(1.-step(37.,p.y));
  c+=bracket*vec3(8.,18.,5.)*(1.-smoothstep(42.,88.,p.y))*(1.-smoothstep(53.,74.,p.x));
  c+=vec3(3.,4.,3.)*exp(-crownDistance(p,vec2(441.,370.),vec2(47.,52.)));
  c=clamp(c/255.,0.,1.);
  c=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
