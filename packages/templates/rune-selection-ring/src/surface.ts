export const MASK = /* glsl */ `
varying vec2 screen;
uniform float radius,aspect,frame;
void main(){
  // 640×360 画面横向一阶约 10 单位，纵向一阶约 5.6 单位。
  vec2 tile=(floor(screen*64.)+.5)/64.;
  float d=length((tile-.5)*vec2(aspect,1.))*734./length(vec2(aspect,1.));
  if(frame<274.?d<radius:d>radius)discard;
  gl_FragColor=vec4(0.);
}`;
const COMMON = /* glsl */ `
varying vec2 screen;
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.0671,.00584))));}
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const WALL = /* glsl */ `${COMMON}
uniform float shift,aspect;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  vec2 cell=(p+vec2(3.,4.))/38.;
  vec2 tile=floor(cell*4.);
  float a=hash(tile);
  vec2 grid=abs(fract(cell)-.5);
  float line=smoothstep(.45,.494,max(grid.x,grid.y));
  float radial=length(p*vec2(.00378,.00438));
  float strength=clamp(1.39-radial,0.,1.);
  vec3 c=mix(vec3(13.,4.,4.),vec3(7.,4.,10.),shift);
  c+=vec3(3.,5.,4.)*smoothstep(1.24,1.45,radial);
  vec3 hue=mix(vec3(153.,5.,4.),vec3(37.,4.,147.),shift);
  float spot=smoothstep(.84,.98,a)*smoothstep(.35,.85,strength);
  float falloff=1.-.32*smoothstep(35.,120.,p.y);
  c+=hue*strength*falloff*(.945+.082*line+.065*(a-.5)+.091*spot);
  c+=vec3(10.,4.,9.)*spot;
  // 下半部的光留在横幅两侧，上沿的亮度随换位滞后变化。
  vec2 halo=(p-vec2(0.,86.))/vec2(230.,96.);
  c+=mix(vec3(13.,4.,4.),vec3(22.,8.,21.),shift)*exp(-dot(halo,halo));
  c+=hue*.15*exp(-pow(abs(p.x-196.)/51.,2.)-pow(abs(p.y+171.)/39.,2.));
  // 横幅下方的光照向下迅速衰减。下缘右侧比左侧暗，中心仍保留一束紫光。
  float lower=smoothstep(104.,182.,p.y);
  float bottomShade=.19+.12*smoothstep(-80.,195.,p.x)+.19*smoothstep(135.,310.,abs(p.x));
  c*=1.-lower*vec3(bottomShade*.79,.58,bottomShade);
  c-=vec3(0.,1.,5.)*smoothstep(96.,154.,p.y)*shift;
  // 侧卡和金条在墙面上方各有一层散光，下沿留出暗角。
  vec2 pool=(vec2(abs(p.x),p.y)-vec2(245.,104.))/vec2(105.,74.);
  c+=mix(vec3(36.,4.,1.),vec3(12.,4.,33.),shift)*exp(-dot(pool,pool));
  c+=mix(vec3(19.,4.,2.),vec3(8.,5.,24.),shift)*exp(-pow(abs(p.y-130.)/42.,2.));
  c-=vec3(8.,0.,0.)*(1.-shift)*smoothstep(230.,310.,abs(p.x))*(1.-smoothstep(-100.,15.,p.y));
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const FACE = /* glsl */ `${COMMON}
uniform vec3 tint;
uniform float slant,fade;
void main(){
  vec2 q=screen-.5;
  q.y*=1.+q.x*slant*.088;
  vec2 d=(vec2(.5,.461)-abs(q))*vec2(148.,256.);
  float edge=min(min(d.x,d.y),max(d.x-13.,d.y-12.));
  if(edge<0.)discard;
  // 符号固定在卡面上，随机种子只取行号和底色，避免转动时笔画跳变。
  vec2 glyph=floor(vec2(abs(q.x)*148.-47.,(q.y+sign(q.x)*.13)*256.+58.)/2.3);
  float rune=0.;
  if(glyph.x>=0.&&glyph.x<7.&&glyph.y>=0.&&glyph.y<48.){
    float row=floor(glyph.y/8.);
    float y=mod(glyph.y,8.);
    float x=glyph.x;
    float form=floor(6.*hash(vec2(row+sign(q.x)*8.,tint.g)));
    if(y<7.){
      bool stroke=form==0.?x==1.||y==2.||x==5.&&y>=2.:
        form==1.?y==5.||x==5.&&y<5.||x==2.&&y==2.:
        form==2.?x==3.&&y<6.||y==4.&&x<4.||y==1.&&x>2.:
        form==3.?x==2.&&y>1.||x==5.&&y<5.||y==3.&&x>1.:
        form==4.?x==1.&&y<5.||x==5.&&y>2.||y==3.&&x<=5.:
          x==4.||y==2.&&x<4.||x==1.&&mod(y,3.)==0.;
      if(stroke)rune=1.;
    }
  }
  vec2 v=q*vec2(4.6,3.1);
  float light=exp(-dot(v,v));
  float strength=.48-.095*q.y+.055*exp(-edge*.21)+.22*rune;
  vec3 c=tint*strength;
  if(tint.b>180.){
    float band=smoothstep(-.4,.32,q.y);
    vec2 pool=q*vec2(5.2,4.9);
    c=mix(vec3(30.,0.,130.),vec3(33.,0.,118.),band)
      +vec3(56.,31.,44.)*exp(-dot(pool,pool))+vec3(25.,4.,55.)*rune;
  }
  else if(tint.g>140.&&tint.r<20.)c+=vec3(4.,13.,5.)+vec3(15.,31.,9.)*light;
  else if(tint.r>210.&&tint.g<20.)c+=vec3(5.,-3.,-4.)+vec3(5.,6.,8.)*light
    +vec3(10.,0.,0.)*smoothstep(.12,.45,abs(q.x))
    +vec3(-13.,7.,26.)*smoothstep(.2,.9,abs(slant));
  else if(tint.b>150.)c+=vec3(21.,12.,18.)+vec3(17.,19.,22.)*light;
  else c+=vec3(9.,-3.,-5.)+.064*tint*light;
  vec3 rim=tint*.83+vec3(22.);
  if(tint.b>180.)rim=vec3(83.,39.,161.);
  c=mix(c,rim,1.-smoothstep(.8,1.85,edge));
  c+=vec3(31.,18.,21.)*exp(-edge*1.5);
  c+=vec3(17.,11.,14.)*exp(-edge*.17);
  c+=vec3(4.,3.,4.)*smoothstep(.18,.43,q.y);
  gl_FragColor=vec4(lin(c),fade);
  #include <colorspace_fragment>
}`;
export const BANNER = /* glsl */ `${COMMON}
uniform float shift,frame;
void main(){
  vec2 p=abs(screen-.5)*vec2(640.,64.);
  float d=p.x+floor(p.y/5.)*5.-227.;
  float build=smoothstep(21.,43.,frame);
  if(p.x>225.&&frame<35.&&abs(fract((p.x-240.)/40.)-.5)>.5*smoothstep(18.,35.,frame))discard;
  if(p.x<=225.&&build<1.){
    vec2 cell=abs(fract(floor(p/5.)/8.)-.5);
    if(build<=(cell.x+cell.y))discard;
  }
  float y=(.5-screen.y)*64.;
  float bar=y-2.9-(p.x-225.)*.045;
  bool arm=p.x>225.&&abs(bar)<3.;
  // 转角的每一级都有横笔和竖笔，亮面沿上侧折回，底侧的亮面朝向横幅内部。
  float border=1e3;
  for(int i=0;i<5;i++){
    vec2 q=p-vec2(227.-float(i)*5.4,5.+float(i)*5.);
    float horizontal=max(abs(q.x+2.7)-2.7,abs(q.y));
    float vertical=max(abs(q.x),abs(q.y+2.5)-2.5);
    border=min(border,min(horizontal,vertical));
  }
  bool gold=arm||border<3.;
  if(!gold&&(p.y>28.||d>0.))discard;
  vec3 c=gold?vec3(251.,149.,12.):mix(vec3(164.,41.,8.),vec3(125.,39.,109.),shift);
  if(gold&&(arm?bar>1.:border>1.&&y*sign(d)>0.))c=vec3(255.,252.,211.);
  if(!gold){
    float alpha=1.-smoothstep(37.,54.,frame);
    vec2 cell=abs(fract(floor(p/5.)/8.)-.5);
    c+=vec3(20.,8.,17.)*(.6-p.y/28.)-alpha*vec3(55.,28.,15.)*step(.43,cell.x+cell.y);
    c+=shift*vec3(1.,2.,13.)*smoothstep(-2.,22.,-y);
  }
  gl_FragColor=vec4(lin(c),gold?1.:.76);
  #include <colorspace_fragment>
}`;
// 使用本机物品的实际透明边界，反光层跟随卡片投影，替换物品保留本色。
export const REFLECTION = /* glsl */ `${COMMON}
uniform sampler2D tex;
uniform vec3 tint;
float alphaAt(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(tex,uv).a;
}
void main(){
  vec2 uv=(vec2(screen.x,1.-screen.y)-.5)*(154./134.)+.5;
  bool bow=tint.b>180.;
  if(alphaAt(uv)<.5){
    float halo=0.;
    for(int i=0;i<10;i++){
      float a=float(i)*2.4;
      halo+=alphaAt(uv+vec2(cos(a),sin(a))*(.009+.005*float(i)));
    }
    if(halo==0.)discard;
    gl_FragColor=vec4(bow?vec3(.66,.45,1.):lin(tint),halo*(bow?.069:.026));
  }else{
    float l=dot(texture2D(tex,uv).rgb,vec3(.24,.64,.12));
    float edge=1.-alphaAt(uv+vec2(-.01,.01));
    vec3 c=lin(tint)*(.23+1.8*sqrt(l));
    if(bow)c=mix(vec3(.28,.15,.49),vec3(.98,.9,1.),smoothstep(.01,.27,l));
    else if(tint.g>120.&&tint.r>200.)c=mix(vec3(.42,.128,.024),vec3(1.,.86,.32),sqrt(l));
    c=mix(c,vec3(1.,.94,1.),edge*(bow?.96:.6));
    gl_FragColor=vec4(c,bow?.95:.79);
  }
  #include <colorspace_fragment>
}`;
export const POINTER = /* glsl */ `${COMMON}
void main(){
  float d=length(screen-.5)*28.;
  if(d>13.)discard;
  gl_FragColor=vec4(1.,1.,1.,d>10.7?1.:.16);
  #include <colorspace_fragment>
}`;
