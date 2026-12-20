import { GLSL_COMPOSITE, GLSL_NOISE } from '../../_lib/src/shader-kit';

// 远处的散焦光、暖色反射和斜向小光斑只用程序图案。颜色参数以线性 RGB 传入。
export const bg = /* glsl */ `${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform float f;
uniform vec3 green;
float haze(vec2 p,vec2 c,vec2 s,float r){
  vec2 d=abs(p-c)-s;
  return 1.-smoothstep(-r,r,max(d.x,d.y));
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320.,180.);
  vec2 q=p+vec2(3.*sin(f*.016),2.*cos(f*.021));
  float n=fbm(q*.019,33u);
  float glow=haze(q,vec2(262.,52.),vec2(225.,55.),27.);
  float light=.15+.21*n+glow*(.24+.48*n);
  float early=1.-smoothstep(8.,38.,f);
  vec3 phase=vec3(1.)+early*vec3(-.10,.50,-.28);
  light+=.31*haze(q,vec2(56.,89.),vec2(17.,55.),20.);
  light+=.18*haze(q,vec2(385.,195.),vec2(209.,58.),58.);
  light+=.105*haze(q,vec2(300.,38.),vec2(135.,6.),10.);
  vec3 c=pow(max(green*phase,vec3(0.)),vec3(.45455))*light+vec3(.009,.024,.013)*n;
  float floorGlow=smoothstep(289.,334.,p.y);
  float reflection=fbm(q*vec2(.013,.083)+vec2(0.,f*.007),152u);
  vec3 glints=mix(vec3(.42,.12,.055),vec3(.15,.38,.39),vnoise(q*vec2(.014,.067),17u));
  glints=mix(glints,vec3(.36,.49,.14),smoothstep(.53,.74,reflection));
  glints=mix(glints,vec3(.19,.33,.17),.39);
  c=mix(c,glints*(.35+.85*reflection),floorGlow);
  vec2 cell=(p+vec2(f*.018,f*.027))/33.25;
  vec2 a=fract(cell)-.5;
  a.x+=.32*a.y;
  float fleck=1.-smoothstep(.68,1.,length(a*vec2(13.,6.3)));
  c+=fleck*(.027+.045*rand2(ivec2(floor(cell)),17u));
  float vignette=1.-.71*smoothstep(.56,1.24,length((screen-.5)*vec2(1.88,1.83)));
  gl_FragColor=vec4(pow(max(c*vignette,vec3(0.)),vec3(2.2)),1.);
}`;

// 暗底在滚动合成后面，细线和菱形四角的外晕不受裁窗限制。
export const frame = /* glsl */ `${GLSL_COMPOSITE}
varying vec2 screen;
uniform vec2 size;
uniform vec2 bounds;
uniform float open;
void main(){
  vec2 p=(screen-.5)*size;
  vec2 d=abs(p)-bounds*vec2(open,1.);
  float edge=max(d.x,d.y);
  float corner=abs(d.x)+abs(d.y);
  float inner=1.-smoothstep(-.6,.6,edge);
  vec4 c=pm(vec3(.005,.006,.005),inner*.92);
  float rim=1.-smoothstep(.36,1.16,abs(edge));
  float diamond=1.-smoothstep(10.7,12.2,corner);
  float bloom=.36*exp(-length(d)*.073)+.061*exp(-abs(edge)*.159);
  c=over(pm(vec3(1.),clamp(max(rim,diamond)+bloom,0.,1.)),c);
  gl_FragColor=straight(c);
}`;

// 窗口展开时按深度裁掉左右两边，纵向由合成自身的边界裁切。
export const aperture = /* glsl */ `
varying vec2 screen;
uniform float open;
void main(){
  if(abs(screen.x-.5)<open*.5) discard;
  gl_FragColor=vec4(0.);
}`;

// 色条的格数随队员数变化，空席占末尾一席的长度，补齐后才全亮。
export const bar = /* glsl */ `
varying vec2 screen;
uniform vec3 tint;
uniform float fill, cells;
void main(){
  vec2 p=screen*vec2(402.,24.);
  float edge=min(p.x,402.-p.x);
  float x=(p.x-3.)/396.;
  float y=p.y-10.;
  if(abs(y)>10.5||edge<1.) discard;
  float segment=fract(x*cells);
  float groove=smoothstep(0.,.08,min(segment,1.-segment));
  float gloss=.47+.44*(1.-smoothstep(1.,5.,abs(y)))+.16*(1.-screen.y);
  vec3 face=x<=fill?tint:vec3(.112,.102,.12);
  vec3 c=face*gloss*(.52+.48*groove);
  c+=vec3(.085)*(1.-smoothstep(.1,1.35,abs(y+4.)))*groove;
  if(y>5.5||y< -5.5||edge<3.) c=face*(y < 0. ? .19 : .052);
  if(y>8.||y< -7.||edge<2.) c=vec3(.002);
  gl_FragColor=vec4(c,1.-.88*smoothstep(8.5,10.6,abs(y)));
}`;

// 两侧滚动的短线段留在头像之外，不依赖外部字体或字形。
export const ticks = /* glsl */ `${GLSL_NOISE}
varying vec2 screen;
uniform vec3 tint;
uniform float scroll;
void main(){
  vec2 p=(screen-.5)*vec2(446.,146.);
  if(abs(p.x)<209.) discard;
  vec2 cell=vec2((abs(p.x)-209.)/2.25,(p.y+scroll)/2.25);
  ivec2 i=ivec2(floor(cell));
  float row=rand1(i.y,29u);
  bool dash=row>.77&&i.x>0&&i.x<5;
  bool spark=rand2(i,41u)>.82;
  if(!dash&&!spark) discard;
  float fade=1.-smoothstep(53.,73.,abs(p.y));
  gl_FragColor=vec4(mix(vec3(.63),tint,.19+.64*step(0.,p.x)),.72*fade);
}`;

export const track = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 q=abs(screen-.5)*vec2(464.,24.);
  if(q.y>10.||q.x>231.||(q.x>227.&&q.y>6.)) discard;
  gl_FragColor=vec4(vec3(.001,.003,.002),q.y > 7. ? .68 : .85);
}`;

export const grip = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 q=abs(screen-.5)*vec2(78.,10.);
  if(q.x>35.&&q.y>2.) discard;
  gl_FragColor=vec4(vec3(mix(1.,.82,smoothstep(.7,1.,screen.y))),1.);
}`;

// 在箭头局部坐标内按点到边的距离画深色外缘，尖端是变换原点。
export const pointer = /* glsl */ `
varying vec2 screen;
const vec2 points[7]=vec2[7](
  vec2(0.,0.),vec2(11.6,25.),vec2(3.,21.),vec2(3.,32.),
  vec2(-3.,32.),vec2(-3.,21.),vec2(-11.6,25.)
);
void main(){
  vec2 p=screen*vec2(30.,38.)-vec2(15.,3.);
  bool inside=false;
  float edge=100.;
  for(int i=0;i<7;i++){
    vec2 a=points[i],b=points[(i+1)%7],v=b-a;
    edge=min(edge,length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.)));
    if((a.y>p.y)!=(b.y>p.y)&&p.x<a.x+(p.y-a.y)*v.x/v.y) inside=!inside;
  }
  float d=inside?-edge:edge;
  gl_FragColor=vec4(vec3(1.-smoothstep(-.9,-.05,d)),1.-smoothstep(1.1,2.,d));
}`;

// 资源栈缺模型或物品时仍要看得出人数及空位。仅用几何图案，不携带皮肤或物品文件。
export const fallbackFace = /* glsl */ `
varying vec2 screen;
uniform vec3 tint;
uniform float variant;
void main(){
  vec2 p=floor(screen*8.);
  float v=fract(variant*.618);
  vec3 base=mix(vec3(.27,.137,.08),vec3(.88,.63,.4),v);
  vec3 cap=mix(vec3(.018,.02,.04),tint,.13+.55*v);
  vec3 c=base;
  if(p.y<2.||(p.y==2.&&mod(p.x+variant,4.)<2.)||p.x==0.||p.x==7.) c=cap;
  if(p.y==4.&&(p.x==1.||p.x==2.||p.x==5.||p.x==6.)) c=(p.x==2.||p.x==5.)?vec3(.009):vec3(.92);
  if(p.y==6.&&(p.x==3.||p.x==4.)) c=base*.32;
  if(screen.y<.035) c+=.12;
  if(screen.y>.945||screen.x>.96) c*=.53;
  gl_FragColor=vec4(c,1.);
}`;

export const vacant = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 p=floor(screen*16.)-7.5;
  vec2 q=abs(p);
  if(q.x+q.y>12.) discard;
  float edge=max(max(q.x,q.y),q.x+q.y-4.);
  vec3 c=vec3(.009,.012,.014);
  if(edge>5.||abs(p.x-p.y)<2.) c=vec3(.22,.225,.245)*(.64+.51*(1.-screen.y));
  if(edge>7.) c*=p.y < 0. ? 1.9 : .32;
  gl_FragColor=vec4(c,1.);
}`;

export const shadow = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 d=abs(screen-.5);
  float opacity=.78*(1.-smoothstep(.39,.5,max(d.x,d.y)));
  gl_FragColor=vec4(vec3(.002),opacity);
}`;

// 交错菱形从中心打开，尾段从左向右清空。只写深度，漏出的像素保持透明。
export const dissolve = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform vec4 holes;
uniform float originX;
void main(){
  bool leave=holes.z>0.;
  vec2 p=(screen-.5)*size;
  vec2 origin=vec2(originX,0.);
  vec2 cell=abs(mod(p-origin+40.,80.)-40.);
  float d=min(cell.x+cell.y,80.-cell.x-cell.y);
  vec2 design=(screen-.5)*vec2(640.,360.);
  float radius=holes.x+holes.y*dot(design,design)/40000.;
  float advance=max(0.,holes.z-screen.x*640.-.075*(180.-abs(design.y)));
  if(leave)radius=advance*(holes.w+.000085*advance);
  if(d>=radius)discard;
  gl_FragColor=vec4(0.);
}`;
