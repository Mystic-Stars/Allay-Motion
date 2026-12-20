export const VERTEX = /* glsl */ `
varying vec2 screen;
void main(){
  screen=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const SURFACE = /* glsl */ `
varying vec2 screen;
float stone(vec2 id){
  vec3 q=fract(id.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 linearRGB(vec3 c){
  c=clamp(c/255.,0.,1.);
  return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));
}`;
// 深度层在画面上方镂出逐渐连成一片的像素孔，方框和物品共用同一边界。
export const REVEAL = /* glsl */ `
${SURFACE}
uniform float opening,slide,aspect,leading;
void main(){
  vec2 uv=screen+vec2(slide,0.);
  vec2 tile=floor(uv*vec2(41.5*aspect,41.5));
  vec2 head=abs((uv-vec2(.789,.914))*vec2(360.*aspect,360.));
  if(max(head.x,head.y)<4.6 && leading>.05)discard;
  float cloud=stone(floor(tile/4.))-.5;
  float drift=.116*cloud+.114*(stone(floor(tile/2.))-.5)+.048*(stone(tile)-.5);
  float middle=smoothstep(.16,.39,opening)*(1.-smoothstep(.61,.93,opening));
  // 左右外缘晚于中段。大块像素从底沿脱离，穿过中段后逐渐连成片。
  float center=1.-smoothstep(.24,.44,abs(uv.x-.44));
  drift+=middle*(center-.66)*.123;
  float cluster=stone(floor((tile+vec2(1.,2.))/3.));
  drift+=step(.83,cluster)*(.37+.12*cloud)*(1.-smoothstep(.42,.78,opening))*smoothstep(.07,.29,opening);
  drift-=.085*middle;
  drift+=.22*step(.973,stone(tile+17.))*(1.-smoothstep(.13,.52,opening));
  if(uv.x<1.&&uv.y+drift>1.-opening)discard;
  gl_FragColor=vec4(0.);
}`;
export const WALL = /* glsl */ `
${SURFACE}
uniform float zoom,slide,aspect,focus;
void main(){
  vec2 uv=screen+vec2(slide,0.);
  vec2 p=(uv-.5)*vec2(540.*aspect,540.)/zoom+vec2(480.+51.*focus,270.);
  // 四排一组，厚砖、窄砖和错开的两道暗缝随推镜一起放大。
  float h=mod(p.y-14.,178.);
  float row=h<56.?0.:h<100.?1.:h<144.?2.:3.;
  float y=h-(row==0.?0.:row==1.?56.:row==2.?100.:144.);
  float height=row==0.?44.:row==3.?24.:34.;
  float x=p.x-(row==0.?44.:row==1.?0.:row==2.?55.:144.);
  vec2 id=vec2(floor(x/178.),floor((p.y-14.)/178.)*4.+row);
  float w=mod(x,178.);
  float edge=min(min(w,166.-w),min(y,height-y));
  float face=smoothstep(-.65,.65,edge);
  float wear=stone(floor(p/11.));
  float cut=stone(floor(p/vec2(44.,11.)));
  // 每块的左上棱最亮，右侧有不规则阶梯暗面。砌缝保留深紫反光。
  float bevel=1.-smoothstep(9.,13.,w);
  float notch=step(110.+33.*cut,w);
  float light=.84+.09*stone(id)+.1*cut+.07*wear+.16*bevel;
  light+=.12*(1.-smoothstep(9.,12.,y))-.19*notch-.09*step(154.,w);
  float shade=mix(.55+.09*wear,light,face);
  float t=clamp(uv.y,0.,1.);
  vec3 dusk=mix(vec3(5.,3.,6.),vec3(68.,0.,42.),pow(t,1.18));
  dusk=mix(dusk,mix(vec3(6.,0.,3.),vec3(24.,0.,15.),t),focus);
  vec3 c=vec3(1.,.4,1.)+dusk*shade;
  c*=1.-.16*smoothstep(.43,.74,length(uv-.5));
  gl_FragColor=vec4(linearRGB(c),1.);
  #include <colorspace_fragment>
}`;
// 环上的接缝按圆周分段，亮边随轴转动。内外轨分别计算暗边、高光和离焦。
export const RINGS = /* glsl */ `
${SURFACE}
uniform float angle,focus,blur;
void main(){
  vec2 p=(screen-.5)*372.;
  float r=length(p),a=atan(p.y,p.x)-angle;
  bool inner=r<112.;
  float dist=r-(inner?72.:166.);
  float d=abs(dist),width=inner?3.55:8.3;
  float soft=inner?.7:.7+blur*4.;
  float edge=1.-smoothstep(width-soft,width+soft,d);
  float lane=(a/6.2831853+.5)*(inner?36.:72.);
  float detail=stone(vec2(floor(lane),floor(dist*.55)));
  float seam=1.-smoothstep(.025,.13,abs(fract(lane)-.5));
  float raised=1.-smoothstep(.13,1.,d/width);
  float facet=stone(vec2(floor(lane*2.),floor(dist+8.)));
  float brightness=(.47+.40*raised+.18*detail+.1*facet)*(1.-.36*seam);
  vec3 silver=mix(vec3(181.,178.,181.),vec3(252.,16.,91.),focus);
  vec3 c=(inner?silver:vec3(63.,64.,64.)*(1.-blur*.64))*brightness;
  float lip=1.-smoothstep(.15,.68,abs(d-width+.62));
  c+=vec3(41.)*lip*(inner?1.:.4)*(1.-.85*blur*(inner?0.:1.));
  if(inner){
    c+=focus*vec3(68.,56.,64.)*raised*detail;
    c=mix(c,vec3(197.,3.,60.),focus*(1.-edge));
  }else{
    c*=.65+.35*smoothstep(.32,1.1,abs(d-5.));
  }
  float glow=inner?focus*.084*exp(-d*.25):0.;
  gl_FragColor=vec4(linearRGB(c),max(edge,glow));
  #include <colorspace_fragment>
}`;
export const FRAME = /* glsl */ `
${SURFACE}
uniform float focus,blur;
void main(){
  vec2 q=screen-.5;
  float d=36.-82.*max(abs(q.x),abs(q.y));
  float softness=.94+4.7*blur+focus*.5;
  float band=6.+1.25*focus;
  float edge=1.-smoothstep(band-softness,band+softness,d);
  float relief=1.-smoothstep(.2,3.8+blur,abs(d-2.));
  float grain=stone(floor(screen*15.))-.5;
  float light=.70+.25*relief-.17*(q.x+q.y)+.15*grain;
  vec3 rim=mix(vec3(150.,149.,151.),vec3(255.,53.,143.),focus)*light;
  float lip=1.-smoothstep(.35,1.1+blur,abs(d-1.));
  float bevel=1.-smoothstep(.2,1.4+blur,abs(d-4.8));
  rim+=mix(vec3(38.),vec3(91.,62.,74.),focus)*lip;
  rim+=vec3(24.,17.,22.)*bevel;
  vec3 base=mix(vec3(62.),vec3(128.,23.,76.),focus);
  vec3 c=mix(base*(1.+grain*.13-.47*exp(-abs(d-band-1.)*.33)),rim,edge);
  c*=1.-.27*(1.-smoothstep(0.,1.+blur,abs(d-band-.5)));
  gl_FragColor=vec4(linearRGB(c*(1.-.82*blur)),smoothstep(-softness,softness,d));
  #include <colorspace_fragment>
}`;

// 所有扇区共享一根径向标尺，填充从针轴外开始。指针为白线，选区另有外沿标记。
export const METER = /* glsl */ `
${SURFACE}
uniform float stepAngle,pointer,selected;
uniform float radii[6];
void main(){
  vec2 p=(screen-.5)*2.12;
  float r=length(p);
  float theta=atan(p.y,p.x)+1.5707963;
  float sector=mod(theta+.5*stepAngle,6.2831853);
  int i=int(min(5.,floor(sector/stepAngle)));
  float d=abs(mod(sector,stepAngle)-.5*stepAngle);
  bool activeSector=abs(float(i)-selected)<.5;
  float lane=abs(sin(d))*r;
  vec3 c=vec3(26.,10.,25.);
  if(abs(d-.5*stepAngle)*r<.005)c=vec3(83.,47.,69.);
  if(lane<.038&&r<1.)c=vec3(81.,44.,70.);
  if(lane<.061&&abs(fract((r-.12)*11.363636+.5)-.5)<.045)c=vec3(155.,120.,141.);
  if(r>.12&&r<radii[i]&&lane<.027)c=vec3(255.,51.,135.);
  if(abs(r-.995)<.012)c=activeSector?vec3(255.,48.,125.):vec3(144.,137.,147.);
  vec2 axis=vec2(cos(pointer),sin(pointer));
  if(abs(dot(p,vec2(axis.y,-axis.x)))<.009&&dot(p,axis)>0.&&r<.94)c=vec3(255.,246.,253.);
  if(r<.12)c=mix(vec3(87.,40.,72.),vec3(239.,226.,236.),smoothstep(.08,.115,r));
  gl_FragColor=vec4(linearRGB(c),1.-smoothstep(1.003,1.012,r));
  #include <colorspace_fragment>
}`;


// 盘心只叠一层玻璃反光和下沿银托，底下仍是本机方块。
export const HUB_LIGHT = /* glsl */ `${SURFACE}
void main(){
  vec2 p=floor(screen*8.)+.5;
  float glint=(1.-step(.51,abs(p.x-2.5)))+(1.-step(.51,abs(p.y-2.5)));
  float falloff=smoothstep(3.,7.,p.y)+.5*step(3.5,p.x);
  bool lip=p.y>7.||(p.y>6.&&abs(p.x-4.)>3.);
  float a=clamp(.074+.046*glint-.039*falloff,.008,.19);
  gl_FragColor=vec4(linearRGB(lip?vec3(229.,226.,233.):vec3(232.,230.,245.)),lip?.96:a);
  #include <colorspace_fragment>
}`;
