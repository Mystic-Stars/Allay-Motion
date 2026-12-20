const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,edge;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.0671,.00584))));}
float noise(vec2 p){
  vec2 cell=floor(p),u=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),u.x),mix(hash(cell+vec2(0.,1.)),hash(cell+1.),u.x),u.y);
}
float bell(vec2 q){return exp(-dot(q,q));}
`;
export const ROOM = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))+vec2(320.-edge,180.);
  vec2 q=p-vec2(167.,178.);
  vec2 v=p+vec2(f*.034,0.);
  float fog=noise(v/63.)+.57*noise(v/29.)+.24*noise(v/14.)+.09*noise(v/6.);
  // 台阶的横向步长约 16，转角有轻微虚焦。
  float y=(p.y-22.)/19.;
  float stair=102.-16.*(floor(y)+smoothstep(.76,1.,fract(y)));
  float stairs=smoothstep(stair-9.,stair+9.,p.x);
  float light=bell((p-vec2(221.,64.))/vec2(277.,178.));
  float haze=light*(.48+.43*fog)*mix(.025,1.,stairs);
  haze+=.40*bell((p-vec2(589.,157.))/vec2(70.,123.));
  haze+=.49*bell((p-vec2(297.,310.))/vec2(57.,62.));
  haze*=1.-.32*bell((p-vec2(249.,110.))/vec2(33.,39.));
  vec3 c=vec3(1.,4.,2.)+haze*vec3(39.,119.,66.);
  c+=vec3(18.,60.,32.)*bell((p-vec2(244.,192.))/vec2(46.,33.));
  c+=vec3(18.,34.,30.)*bell((p-vec2(244.,65.))/vec2(27.,17.));
  c+=vec3(10.,33.,18.)*bell((p-vec2(59.,284.))/vec2(109.,46.))*fog;
  vec2 warp=vec2(noise(v/25.),noise(v/25.+13.))-.5;
  warp+=.5*(vec2(noise(v/13.),noise(v/11.+9.))-.5);
  vec2 w=q+warp*33.;
  float smoke=length(w/vec2(73.,54.))-1.;
  float trail=w.y-w.x*.31-47.;
  float tuft=bell((w-vec2(106.,74.))/vec2(29.,24.));
  float broad=bell(vec2(smoke*2.9,0.))*smoothstep(-63.,28.,w.y);
  broad+=bell(vec2(trail/19.,0.))*smoothstep(-30.,21.,w.x);
  c+=vec3(32.,101.,55.)*(broad*bell(q/vec2(176.,94.))+tuft*1.17)*(.64+.33*fog);
  c+=vec3(18.,52.,30.)*bell((w-vec2(24.,-42.))/vec2(37.,21.))*fog;
  float x=p.x+p.y*.14+9.*warp.x;
  float shafts=bell(vec2((x-378.)/12.,p.y/100.))+.67*bell(vec2((x-590.)/12.,(p.y-87.)/52.));
  shafts+=.45*bell(vec2((p.x-135.-p.y*.13)/7.,p.y/68.));
  c+=vec3(101.,169.,145.)*shafts;
  c+=vec3(37.,112.,65.)*exp(-abs(x-378.)*.07)*smoothstep(250.,354.,p.y);
  c+=vec3(36.,103.,72.)*(bell((p-vec2(243.,54.))/vec2(22.,6.)+vec2(0.,.065*(p.x-243.)))+bell((p-vec2(266.,111.))/8.)+bell((p-vec2(326.,25.))/8.));
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
uniform vec3 upper,lower;
// 主烟缕沿不同的轴线上升。回卷处用局部扩张和横向分叉，宽度按各高度的揭开比例增加。
float strand(vec2 g,float width){
  float y=g.y+clamp(f-18.,-6.,9.)*2.;
  float early=max(0.,1.-abs(f-18.)*.15);
  float spread=.5*width;
  // f15–18 上方各股还没有汇合，尤其是 y168 的窄缝。
  spread-=4.*bell(vec2((y-168.)/27.,(f-17.)/1.7));
  spread+=4.*bell(vec2((y-104.)/65.,(f-19.)/3.8));
  spread+=4.*bell(vec2((y-222.)/61.,(f-16.)/2.6));
  spread-=5.*bell(vec2((y-275.)/45.,(f-20.)/2.));
  spread-=9.*bell(vec2((y-22.)/42.,(f-27.)/4.));
  float x=g.x+2.5*sin(y*.083+g.x*.017);
  float a=abs(x-26.-6.*sin(y*.048))-spread;
  a=min(a,length((vec2(x,y)-vec2(62.,72.))*vec2(.86,1.18))-spread-12.);
  float b=153.+12.*sin(y*.048-1.6)-63.*smoothstep(244.,339.,y);
  b-=12.*bell(vec2((y-239.)/40.,0.));
  float d=abs(x-b)-spread+4.-12.*bell(vec2((y-161.)/33.,0.));
  d=min(d,length((vec2(x,y)-vec2(185.,167.))*vec2(.85,1.))-spread+4.);
  float c=abs(x-213.-6.*sin(y*.035-3.6)+20.*smoothstep(270.,336.,y))-spread+5.;
  c=min(c,length((vec2(x,y)-vec2(230.,252.))*vec2(.68,.94))-spread-6.);
  float spiral=length((vec2(x,y)-vec2(291.,213.))*vec2(.9,1.));
  float curve=abs(spiral-41.)-spread*.46+3.+max(0.,(y-238.)*.6);
  curve=min(curve,abs(x-263.)+abs(y-168.)*.6-.35*spread-4.);
  float e=abs(x-342.-22.*sin(y*.041+1.2)-17.*sin(y*.013-1.7))-spread+10.;
  e=min(e,length((vec2(x,y)-vec2(338.,183.))*vec2(.56,1.))-spread-2.);
  e=min(e,length((vec2(x,y)-vec2(325.,332.))*vec2(.86,1.))-spread-7.);
  float h=abs(x-423.-10.*sin(y*.043+3.8)-15.*bell(vec2((y-166.)/36.,0.)))-spread+5.;
  h=min(h,length((vec2(x,y)-vec2(443.,16.))*vec2(.53,1.))-spread-9.);
  float j=abs(x-541.+9.*sin(y*.021)-17.*bell(vec2((y-250.)/33.,0.)))-spread-3.;
  j=min(j,length((vec2(x,y)-vec2(521.,164.))*vec2(.72,1.16))-spread-6.+10.*early);
  j=min(j,length((vec2(x,y)-vec2(509.,312.))*vec2(.7,1.))-spread-5.);
  float k=abs(x-652.+17.*smoothstep(152.,328.,y))-spread+14.;
  float dist=min(min(min(a,d),min(c,curve)),min(min(e,h),min(j,k)));
  return dist+early*2.+(noise(g/18.)-.5)*5.-max(0.,width-65.)*.41;
}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))+vec2(320.,180.);
  if(f>11.&&(edge<=0.||p.x>=edge)){
    if(f>=34.)discard;
    vec2 g=(floor(screen*vec2(85.,48.))+.5)*vec2(640./85.,7.5);
    float b=g.y/60.-.5;
    float width=upper.x+(upper.y-upper.x)*clamp(b,0.,1.)+(upper.z-upper.y)*clamp(b-1.,0.,1.)
      +(lower.x-upper.z)*clamp(b-2.,0.,1.)+(lower.y-lower.x)*clamp(b-3.,0.,1.)+(lower.z-lower.y)*clamp(b-4.,0.,1.);
    if(f<15.){
      float t=clamp(f-12.,0.,3.);
      float stem=abs(g.x-164.+.35*(g.y-298.)+4.*t);
      float hook=length((g-vec2(128.,332.-10.*t))*vec2(.33,1.));
      float left=abs(g.x-20.-.1*(337.-g.y));
      float right=abs(g.x-543.+.48*(g.y-330.));
      float loop=abs(length((g-vec2(205.,340.))*vec2(.75,1.))-22.);
      if(f>=12.&&((stem<3.+4.*t&&g.y>294.-25.*t&&g.y<326.-4.*t)||
          hook<8.*t||left<4.+2.*t&&g.y>350.-23.*t||right<3.*t&&g.y>349.-26.*t||
          loop<4.*t&&g.y>345.-24.*t))discard;
    }else if(width>=100.||(width>0.&&g.y>max(0.,127.-61.*(f-15.))&&strand(g,width)<0.))discard;
  }
  gl_FragColor=vec4(0.);
}`;
export const LETTERING = /* glsl */ `${UV}
uniform sampler2D ink;
uniform float progress;
uniform vec2 extent;
uniform bool green;
float glyph(vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(ink,uv).r;
}
void main(){
  vec2 p=(screen-.5)*(extent+vec2(18.,16.));
  float depth=green?6.:2.;
  p.y+=p.x*(green?.008:.024);
  vec2 uv=p/extent+.5;
  uv.x=.5+(uv.x-.5)/(1.+(green?.103:.048)*(uv.y-.5));
  if(uv.x>progress||progress<=0.)discard;
  float face=glyph(uv),side=0.;
  for(int j=1;j<=6;j++)side=max(side,glyph(uv-vec2(0.,depth*float(j)/6./extent.y)));
  if(face+side<.5)discard;
  vec2 cell=floor(p/vec2(20.,9.));
  float chip=fract(p.x*.05+.11*floor(p.y*.25)+.06*sin(p.y*.54));
  float cracks=step(chip,.055)*step(.72,hash(cell))*step(.5,abs(p.y));
  vec3 front=green?vec3(73.,254.,138.):vec3(250.,249.,254.);
  float shade=smoothstep(0.,depth,p.y-.5*extent.y);
  vec3 wall=green?mix(vec3(29.,112.,61.),vec3(16.,79.,42.),shade):vec3(118.,115.,125.);
  gl_FragColor=vec4(lin(mix(wall,front,face*(1.-.65*cracks))),1.);
  #include <colorspace_fragment>
}`;
