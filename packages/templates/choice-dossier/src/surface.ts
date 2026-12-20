export const MASK = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,aperture,radii[16];
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  if(f<31.){
    // 缝在靠近外缘的一端先闭合，半径随像素位置连续变化。
    vec2 d=abs(fract(vec2(p.x+p.y,p.x-p.y)/90.6)-.5)*90.6;
    float ring=min(16.,length(p)/22.65);
    int k=int(min(14.,floor(ring)));
    float t=k==14?(ring-14.)*.5:fract(ring);
    if(max(d.x,d.y)<mix(radii[k],radii[k+1],t))discard;
  }else{
    vec2 center=vec2(-180.,10.)*min(1.,aspect*9./16.);
    if(length(p-center)>aperture)discard;
  }
  gl_FragColor=vec4(0.);
}`;
export const STONE = /* glsl */ `
varying vec2 screen;
uniform float aspect;
uniform bool trim;
uniform float f,slide;
float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 u=smoothstep(vec2(0.),vec2(1.),fract(p)),q=floor(p);
  return mix(mix(hash(q),hash(q+vec2(1.,0.)),u.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),u.x),u.y);
}
vec3 stone(vec2 p,float rim){
  // 下带横缝在 y329。外带每块约 55.4×27.7，内墙边缘更暗、更软。
  // 两条砖带分别从 y31、329 起算，墙内的暗砖单独对齐。
  float origin=rim>0.&&p.y<180.?31.:329.;
  vec2 b=vec2(p.x,p.y-origin)/27.7;
  b.x+=mod(floor(b.y),2.)-0.5;
  vec2 uv=fract(b*vec2(.5,1.))*vec2(55.4,27.7);
  vec2 d=min(uv,vec2(55.4,27.7)-uv);
  float mortar=min(d.x,d.y);
  float grain=noise(p/3.5)-.5;
  float value=hash(floor(b*vec2(.5,1.)));
  float face=72.+25.*value+17.*grain+10.*(noise(p/10.)-.5);
  face+=14.*(1.-smoothstep(1.,5.,min(uv.x,uv.y)));
  // 下沿比上沿亮。f66 中部砖面亮度约 106，y328 的暗缝约 81，y330 的亮边约 130。
  float bottom=rim*step(180.,p.y);
  face+=bottom*(23.+23.*exp(-abs(uv.y-1.3)*.62)-10.*smoothstep(16.,27.,uv.y));
  face*=mix(.78,.57+.22*bottom,rim)+mix(.22,.43-.22*bottom,rim)*smoothstep(.38,mix(6.,2.2,rim),mortar+grain*.7);
  vec2 patchCoord=(p-vec2(513.,327.))/vec2(31.,52.);
  vec2 topPatch=(p-vec2(510.,16.))/vec2(30.,56.);
  float rock=1.-smoothstep(.62,1.15,min(length(patchCoord),length(topPatch))+grain*.42);
  vec2 chip=p/14.+vec2(.5*floor(p.y/14.),0.);
  float cobble=1.-smoothstep(.28,.59,length(fract(chip)-.5+grain*.23));
  face=mix(face,58.+cobble*(52.+grain*26.)+21.*hash(floor(chip)),rock);
  float mossZone=max(1.-smoothstep(10.,40.,abs(p.x-128.)),1.-smoothstep(5.,34.,abs(p.x-403.)));
  float moss=smoothstep(.36,.61,noise(p/7.)+.42*grain)*max(mossZone,1.-smoothstep(8.,63.,min(p.x,640.-p.x)));
  return (vec3(face,face-1.,face)+moss*vec3(-12.,-3.,-22.)*mix(.23,1.,rim))*mix(.48,1.,rim);
}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(360.*aspect,640./aspect))+vec2(320.,180.);
  float y=abs(p.y-180.)-slide;
  if(trim&&y<127.)discard;
  float rim=step(127.,y);
  p.y-=rim*slide*sign(p.y-180.);
  vec3 color=stone(p,rim);
  if(rim==0.){
    color=.24*color+.19*(stone(p+vec2(3.1,1.35),0.)+stone(p-vec2(3.1,1.35),0.)
      +stone(p+vec2(-1.35,3.1),0.)+stone(p-vec2(-1.35,3.1),0.));
    color+=vec3(9.)*exp(-abs(p.y-181.)/73.);
    color+=vec3(10.)*smoothstep(176.,270.,abs(p.x-320.));
    color-=vec3(12.)*exp(-abs(p.y-85.)/23.)*(1.-smoothstep(100.,192.,abs(p.x-320.)));
    color*=1.-.37*smoothstep(252.,310.,p.y);
    color*=1.-.58*exp(-abs(y-127.)*.11);
  }
  float x=abs(p.x-320.);
  color*=mix(1.07,1.025,rim)*(1.-mix(.34,.48,rim)*smoothstep(89.,364.,x));
  vec2 corner=abs(p-vec2(324.,188.));
  float drawn=clamp((f-(p.x<320.?18.:39.))/11.,0.,1.);
  float leg=clamp((f-(p.x<320.?44.:50.))/11.,0.,1.);
  if((p.x-324.)*(p.y-188.)>0.&&min(abs(corner.x-217.),abs(corner.y-107.))<.9
    &&corner.x<218.&&corner.y<108.
    &&((abs(corner.y-107.)<.9&&corner.x>202.&&corner.x<202.+15.*drawn)
       ||(abs(corner.x-217.)<.9&&corner.y>107.-15.*leg)))color=vec3(171.);
  vec2 arrow=abs(vec2(p.x-(p.x<320.?43.:589.),p.y-180.));
  float t=smoothstep(38.,55.,f);
  float pulse=1.-smoothstep(2.,12.,min(min(abs(f-68.),abs(f-128.)),abs(f-188.)));
  float radius=mix(11.,7.,p.x<320.?t:1.-pulse);
  float r=arrow.x+arrow.y;
  if(p.x<320.||f>=47.){
    color+=vec3(169.)*exp(-arrow.y*1.12)*(1.-smoothstep(12.,67.,arrow.x));
    color+=vec3(60.)*exp(-r*.08);
    if(r<radius)color=r<radius-2.&&radius<9.?vec3(189.,53.,181.):vec3(221.);
  }
  gl_FragColor=vec4(pow((max(color,vec3(0.))/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;

// 卡底有一圈切角亮边和沿底部向上收的暗面。
export const CARD = /* glsl */ `
varying vec2 screen;
uniform vec3 tint;
void main(){
  vec2 p=abs(screen-.5)*vec2(202.,264.);
  float d=min(min(70.-p.x,101.-p.y),(164.-p.x-p.y)*.7071);
  if(d<0.){
    float haze=exp(d*.097)*smoothstep(-31.,-20.,d);
    gl_FragColor=vec4(tint*1.15,haze*.68);
    #include <colorspace_fragment>
    return;
  }
  float face=.83+.15*cos(screen.x*11.+screen.y*6.)+.48*exp(-d*.074);
  float sheen=.08*exp(-abs(d-4.)*.85)+.08*(1.-screen.y);
  vec3 color=tint*(.41+.59*face+sheen)+vec3(.0003,0.,.00045);
  color*=.38+.62*smoothstep(0.,48.,101.-p.y+7.);
  if(d<1.6)color=tint*(2.75-1.86*screen.y)+vec3(.001);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;
export const WALL = /* glsl */ `
varying vec2 screen;
uniform float aspect,reach;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(10.*min(1.,aspect*9./16.),0.);
  if(length(p)*length(vec2(16./9.,1.))/length(vec2(aspect,1.))>reach)discard;
  vec2 v=(screen-.5)*max(vec2(640.,360.),vec2(360.*aspect,640./aspect));
  vec2 cell=mat2(.966,-.259,.259,.966)*v/94.;
  vec2 jitter=fract(sin(floor(cell)*mat2(5.9,7.1,3.8,15.3))*1923.);
  cell+=.25*(jitter-.5);
  vec2 tile=fract(cell)-.5;
  if(mod(floor(cell.x)+2.*floor(cell.y),3.)<1.)tile=vec2(-tile.y,tile.x);
  float stroke=min(max(abs(tile.x+.26)-.054,abs(tile.y)-.28),max(abs(tile.x)-.31,abs(tile.y-.23)-.054));
  float rune=1.-smoothstep(-.012,.024,stroke);
  float glow=exp(-dot(v/vec2(246.,385.),v/vec2(246.,385.)));
  vec3 c=vec3(5.,0.,3.)+glow*mix(vec3(31.,0.,20.),vec3(91.,0.,56.),screen.y);
  c+=vec3(17.,0.,14.)*rune*glow*(.35+jitter.x);
  vec2 fog=v/vec2(78.,37.);
  float mist=sin(fog.x+sin(fog.y*1.7))*cos(fog.y-.5*fog.x);
  c+=vec3(10.,0.,6.)*glow*mist;
  vec2 spark=v/7.;
  float seed=fract(sin(dot(floor(spark),vec2(15.7,71.4)))*1937.);
  c+=vec3(28.,0.,19.)*smoothstep(.9,1.,seed)*glow*exp(-12.*dot(fract(spark)-.5,fract(spark)-.5));
  gl_FragColor=vec4(pow((max(vec3(0.),c)/255.+.055)/1.055,vec3(2.4))*vec3(.97,0.,.95),1.);
  #include <colorspace_fragment>
}`;
export const PANEL = /* glsl */ `
varying vec2 screen;
uniform float halfHeight,side,radius,fill,plus;
void main(){
  vec2 p=(screen-.5)*vec2(150.,188.);
  if(abs(p.y)>halfHeight)discard;
  float edge=min(75.-abs(p.x),halfHeight-abs(p.y));
  vec3 c=mix(vec3(73.,53.,66.),vec3(48.,53.,8.)-vec3(.068,.025,.018)*p.x,side);
  c+=vec3(1.5)*sin(p.y*.022+p.x*.036);
  if(edge<2.8)c=mix(vec3(244.),vec3(164.,215.,23.),side);
  vec2 q=abs(p-vec2(0.,17.));
  float d=q.x+q.y;
  if(d<radius)c=mix(c,vec3(255.),.21);
  if(d<38.*fill)c=mix(vec3(10.,20.,54.),vec3(31.,5.,38.),side);
  if(d<40.*fill&&d>=38.*fill)c=mix(vec3(47.,87.,148.),vec3(105.,21.,108.),side);
  if(min(q.x,q.y)<2.&&max(q.x,q.y)<8.5*plus)c=mix(vec3(32.,254.,235.),vec3(215.,39.,199.),side);
  if(abs(d-radius)<2. && radius>0.)c=mix(vec3(255.),vec3(187.),side);
  if(abs(max(q.x,q.y)-radius)+min(q.x,q.y)<7. && radius>0.)c=mix(vec3(21.,255.,234.),vec3(230.,20.,201.),side);
  gl_FragColor=vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;

// 保留资源模型的顶点、纹理和侧壁明暗。沿物品长轴区分手柄与受光端。
export const ITEM_VERTEX = /* glsl */ `
varying vec2 itemUv;
varying vec3 faceLight;
void main(){
  itemUv=uv;
  faceLight=color;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
export const ITEM_FRAGMENT = /* glsl */ `
varying vec2 itemUv;
varying vec3 faceLight;
uniform sampler2D itemMap;
uniform float palette, tintStrength;
void main(){
  vec4 source=texture2D(itemMap,itemUv);
  if(source.a<.1)discard;
  float light=sqrt(dot(source.rgb,vec3(.25,.6,.15)));
  float axis=itemUv.x+itemUv.y-1.;
  float head=smoothstep(.02,.23,axis);
  vec3 bronze=mix(vec3(.22,.048,.002),vec3(1.,.75,.105),light);
  vec3 red=mix(vec3(.12,.002,.027),vec3(.96,.072,.10),clamp(light*1.32,0.,1.));
  vec3 ice=mix(vec3(.021,.045,.113),vec3(.65,.95,1.),smoothstep(.07,.72,light));
  vec3 metal=mix(ice,vec3(.91,.99,1.),smoothstep(.55,.92,light));
  vec3 lit;
  if(palette<1.5){
    lit=red*(.55+.62*head);
    lit=mix(lit,bronze,head*smoothstep(.60,.79,light));
  }else if(palette<2.5){
    lit=mix(mix(red,bronze,.62),metal,head);
  }else if(palette<3.5){
    lit=mix(vec3(.12,.045,.28),vec3(.95,.91,1.),smoothstep(.2,.74,light));
  }else{
    lit=mix(red,bronze,smoothstep(.6,.92,light));
  }
  gl_FragColor=vec4(mix(source.rgb,lit,tintStrength)*faceLight,source.a);
  #include <colorspace_fragment>
}`;
