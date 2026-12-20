const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,edge;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
float bell(vec2 p){return exp(-dot(p,p));}
`;
export const ROOM = /* glsl */ `${UV}
uniform float zoom, shift;
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))+vec2(320.,180.);
  p.x-=shift;
  vec2 v=p-vec2(411.,220.);
  // 暗角上叠两束宽度不同的紫光。斜束内部被几条有弧度的暗带截断。
  vec3 c=vec3(12.,10.,15.)+vec3(19.,14.,24.)*bell((p-vec2(285.,205.))/vec2(270.,236.));
  c+=vec3(54.,0.,166.)*bell((p-vec2(24.,-15.))/vec2(172.,73.));
  c+=vec3(20.,17.,62.)*bell((p-vec2(145.,68.))/vec2(80.,85.));
  c+=vec3(7.,11.,3.)*bell((p-vec2(273.,0.))/vec2(97.,40.));
  c+=vec3(9.,0.,12.)*bell((p-vec2(131.,94.))/vec2(93.,52.));
  c+=vec3(16.,3.,48.)*bell((p-vec2(503.,91.))/vec2(68.,51.));
  c+=vec3(16.,9.,58.)*bell((p-vec2(596.,-10.))/vec2(89.,50.));
  c+=vec3(8.,5.,9.)*bell((p-vec2(594.,76.))/vec2(105.,84.));
  c+=vec3(20.,3.,91.)*bell((p-vec2(583.,167.))/vec2(44.,46.));
  // 斜光先穿过分隔线，再从图标框右侧露出。弯折暗带在光束内部逐渐变窄。
  float along=v.x+.72*v.y;
  float across=v.y-.72*v.x;
  float band=sin((along+20.*sin(across*.047)+13.)*.045);
  float beam=bell(vec2(along/239.,across/46.));
  vec3 violet=mix(vec3(36.,5.,144.),vec3(104.,10.,186.),smoothstep(-120.,70.,along));
  c+=beam*violet*(.59+.41*smoothstep(-.13,.32,band));
  c+=vec3(22.,5.,40.)*bell((p-vec2(268.,137.))/vec2(34.,49.));
  // 分隔线左侧的竖向亮斑和图标框上方反射是两组独立的光源。
  c+=vec3(30.,6.,52.)*bell((p-vec2(339.,188.))/vec2(24.,34.));
  c+=vec3(9.,4.,36.)*bell((p-vec2(360.,219.))/vec2(22.,34.));
  c+=vec3(41.,9.,77.)*bell(vec2((p.x-477.)/38.,(p.y-262.-.42*(p.x-477.))/22.));
  c+=vec3(13.,3.,51.)*bell((p-vec2(428.,256.))/vec2(48.,30.));
  c+=vec3(-11.,-4.,17.)*bell((p-vec2(281.,139.))/vec2(24.,31.));
  c+=vec3(1.,0.,17.)*bell((p-vec2(587.,165.))/vec2(17.,27.));
  c-=vec3(6.,2.,12.)*bell((p-vec2(615.,12.))/vec2(43.,40.));
  c-=vec3(4.,0.,10.)*bell((p-vec2(611.,309.))/vec2(35.,48.));
  c+=vec3(29.,0.,123.)*bell((p-vec2(558.,323.))/vec2(35.,23.));
  c+=vec3(5.,3.,19.)*bell((p-vec2(313.,295.))/vec2(103.,63.));
  vec2 q=p-vec2(143.,222.);
  c+=vec3(83.,0.,203.)*bell((p-vec2(81.,282.))/vec2(49.,65.));
  c+=vec3(122.,40.,158.)*bell(vec2((q.x+12.)/62.,(q.y-82.-q.x*.54)/43.));
  c+=vec3(21.,2.,57.)*bell((p-vec2(213.,338.))/vec2(40.,28.));
  // 亮斑在斜边以上，边界以下只保留蓝紫色反光。
  float slope=p.y-333.-.15*(p.x-68.);
  c*=1.-.63*smoothstep(-3.,4.,slope)*(1.-smoothstep(165.,237.,p.x));
  c+=vec3(13.,7.,66.)*bell(vec2((p.x-104.)/64.,(slope-3.)/16.));
  c+=vec3(98.,65.,109.)*bell(vec2((p.x-204.)/35.,(p.y-348.-.29*(p.x-204.))/17.));
  c+=vec3(42.,0.,14.)*bell((p-vec2(76.,314.))/vec2(15.,19.));
  c-=vec3(19.,6.,-9.)*bell((p-vec2(48.,292.))/vec2(32.,27.));
  c+=vec3(8.,2.,-5.)*bell((p-vec2(83.,11.))/vec2(33.,23.));
  c+=vec3(-4.,3.,-12.)*bell((p-vec2(162.,10.))/vec2(64.,31.));
  vec2 u=abs(q)/max(.01,zoom)/vec2(111.,109.);
  float star=max(u.x,u.y)+min(u.x,u.y)*1.85;
  float inner=max(u.x,u.y)+min(u.x,u.y)*1.72;
  float pen=1.-smoothstep(.006,.022,abs(star-1.));
  c=mix(c,vec3(52.,6.,62.)+vec3(34.,4.,39.)*bell(q/75.),.86*(1.-smoothstep(.96,1.,star)));
  float facet=1.-smoothstep(.69,.72,inner);
  c+=vec3(124.,10.,120.)*exp(-abs(inner-.84)*64.);
  c+=vec3(84.,12.,68.)*facet*bell(vec2((q.x+q.y*.44)/24.,q.y/78.));
  c+=vec3(54.,21.,51.)*pen*bell((q-vec2(-79.,19.))/26.);
  c+=vec3(238.,207.,238.)*pen+vec3(41.,4.,42.)*exp(-abs(star-1.)*28.);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const RANK = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 p=(screen-.5)*vec2(98.,15.);
  if(abs(p.x) > 47.5+.13*p.y)discard;
  gl_FragColor=vec4(.96,.866,.956,1.);
  #include <colorspace_fragment>
}`;
// 细框有局部亮边，底边和顶边的亮斑错开，跟随各段描线的先后次序。
export const TRAY = /* glsl */ `
varying vec2 screen;
uniform float f,phase;
void main(){
  vec2 p=(screen-.5)*vec2(214.,90.);
  vec2 d=abs(p)-vec2(93.,30.25);
  float dist=length(max(d,0.))+min(0.,max(d.x,d.y));
  float edge=exp(-dist*dist*1.53)+.053*exp(-abs(dist)*.44);
  float x=p.y<0.?p.x-39.-phase:p.x+14.+phase;
  float cycle=mod(x+46.,92.)-46.;
  float gleam=exp(-cycle*cycle/700.)*smoothstep(22.,30.,abs(p.y));
  float alpha=edge*(.012+gleam*(p.y<0.?.77:.57))*smoothstep(45.,49.,f);
  gl_FragColor=vec4(.98,.83,1.,alpha);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
uniform float bow;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  float t=(p.y-193.)/193.;
  if(p.x>edge+bow*t*t*(.97+.03*t*t))discard;
  gl_FragColor=vec4(0.);
}`;

// 用展品自身的透明度做边缘反光。保留中心青色，斜向两翼与下端反射品红环境光。
export const REFLECTION = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
float ink(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;
  return texture2D(tex,uv).a;
}
void main(){
  vec2 uv=(vec2(screen.x,1.-screen.y)-.5)*1.14+.5;
  float a=ink(uv),nearby=0.;
  for(int i=0;i<8;i++){
    float angle=.785398*float(i);
    vec2 dir=vec2(cos(angle),sin(angle));
    nearby+=ink(uv+.019*dir)+.48*ink(uv+.048*dir);
  }
  float edge=1.-nearby/11.84;
  float lightness=dot(texture2D(tex,uv).rgb,vec3(.28,.58,.14));
  float shaft=1.-smoothstep(.92,1.12,uv.x+uv.y);
  float wing=max(smoothstep(.04,.14,abs(uv.x-uv.y)),smoothstep(1.38,1.54,uv.x+uv.y));
  vec3 rose=mix(vec3(.36,.001,.60),vec3(1.,.16,.91),clamp(lightness*.76+edge*.58,0.,1.));
  vec3 metal=mix(vec3(.025,.5,1.),vec3(.65,1.,1.),lightness);
  vec3 light=mix(metal,rose,wing);
  light=mix(light,vec3(.31,.009,.041)+vec3(.74,.42,.29)*(lightness+edge*.39),shaft);
  float rim=1.-ink(uv+vec2(.009,.006));
  light=mix(light,vec3(1.,.82,.99),.89*rim);
  float alpha=a>.5 ? .93 : nearby*.012;
  gl_FragColor=vec4(mix(vec3(.88,.023,.48),light,a),alpha);
  #include <colorspace_fragment>
}`;

// 从运行时字形求字面、底边和外围柔光；取样时用设计像素计算斜切量。
export const NEON = /* glsl */ `
varying vec2 screen;
uniform sampler2D ink;
uniform vec2 extent;
uniform float progress;
float glyph(vec2 p){
  vec2 uv=p/extent+.5;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(ink,uv).r;
}
void main(){
  vec2 p=(screen-.5)*(extent+vec2(58.,40.));
  p.x+=.185*p.y;
  if(p.x>progress*(extent.x+40.)-.5*extent.x-20.)discard;
  float face=glyph(p), foot=0., halo=0.;
  for(int i=1;i<=6;i++)foot=max(foot,glyph(p-vec2(0.,float(i))));
  for(int j=0;j<12;j++){
    vec2 d=vec2(cos(float(j)*.523599),sin(float(j)*.523599));
    halo+=glyph(p+d*4.)+.73*glyph(p+d*8.)+.27*glyph(p+d*13.);
  }
  float depth=smoothstep(.5*extent.y,.5*extent.y+6.,p.y);
  vec3 side=mix(vec3(.32,.001,.49),vec3(.16,.002,.26),sqrt(depth));
  vec3 color=mix(vec3(.48,0.,.68),side,foot);
  color=mix(color,vec3(.69,0.,.89),face);
  gl_FragColor=vec4(color,max(max(face,foot),halo*.024));
  #include <colorspace_fragment>
}`;
