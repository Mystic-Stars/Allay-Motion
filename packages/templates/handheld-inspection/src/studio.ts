// 墙面与地面分别投影，墙上各条曲线沿不同相位波动，脚下的投影跟着玩家。
export const studio = /* glsl */ `
varying vec2 screen;
uniform vec2 size, foot;
uniform vec3 red;
uniform float f,horizon;
float bell(vec2 v){ return exp(-dot(v,v)); }
float grid(vec2 q){
  vec2 d=abs(fract(q+.5)-.5)/max(fwidth(q),vec2(.001));
  return exp(-min(d.x,d.y)*.32);
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float t=f*.023;
  float settle=smoothstep(14.,65.,f);
  float drift=sin((f-109.)*.023);
  float y=p.y-horizon;
  vec2 a=p-vec2(278.,horizon-142.);
  float falloff=bell(a/vec2(239,115));
  float vertical=clamp((p.y-62.)/150.,-.6,1.3);
  float phase=4.*drift-5.*vertical+2.*sin(.05*p.y);
  float ax=p.x-250.-phase-(1.-settle)*31.;
  float bx=ax+sign(ax)*max(0.,abs(ax)-128.)*.053;
  float wave=sin((p.x-100.)*.023-.4*drift);
  float row=p.y-46.-6.1*wave-3.4*sin(p.x*.011+.016*p.y)-.84*(horizon-274.);
  row+=max(0.,row-80.)*.08;
  float line=grid(vec2(bx/82.,row/48.));
  vec2 rune=(p-vec2(81.+16.*drift,58.+(p.x-80.)*.24))/vec2(7.,9.);
  rune.x+=.3*rune.y; rune.y+=.82*sin(.39*rune.x+t);
  vec2 c=floor(rune);
  float ink=step(.66,fract(sin(dot(c,vec2(37.14,13.87)))*419.13))*step(abs(c.y),2.)*(1.-smoothstep(16.,38.,abs(c.x-25.)))*settle;
  float shade=falloff*(.6+.61*line+.29*ink)*mix(.52,1.,settle);
  if(y>0.){
    float depth=1.+.012*y;
    float fx=(p.x-346.)/depth+9.*sin(y*.115+t)+8.*sin(.03*p.x+.067*y);
    float fy=y/depth+2.4*sin(.019*p.x+t)+1.7*cos(.033*p.x-.07*y);
    float wire=grid(vec2(fx/61.,fy/10.7));
    vec2 code=floor(vec2(fx/5.,fy*1.3));
    float marks=step(.62,fract(sin(dot(code,vec2(14.7,33.8)))*352.6))*step(abs(fy-24.),2.6);
    float pool=bell(vec2((p.x-288.)/232.,(y-76.)/72.));
    shade=pool*(1.13+.58*wire+.28*marks)*mix(.52,1.,settle);
    vec2 e=(p-foot)/vec2(66.,17.);
    shade*=.44+.56*smoothstep(.97,1.03,dot(e,e));
  }
  float vignette=1.-smoothstep(.62,1.39,length((p-vec2(320,180))/vec2(320,233)));
  vec3 rgb=red*shade*vignette;
  rgb+=vec3(.28,.126,.083)*bell((p-foot+vec2(19,136))/vec2(111.,97.));
  rgb+=vec3(.21,.186,.031)*bell((p-vec2(488,145))/vec2(91.,72.))*smoothstep(101.,151.,f);
  rgb+=vec3(.18,.13,.17)*bell((p-foot+vec2(150,149))/vec2(63.,64.));
  gl_FragColor=vec4(pow(clamp(rgb,0.,1.),vec3(2.26)),1.);
}`;

// 深度遮罩只挡住已建好的几何体。三道尖隙和收尾飞溅按参考片离散换形。
export const aperture = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform float frame;
float oval(vec2 p,vec2 c,vec2 r){return length((p-c)/r)-1.;}
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float x=p.x, y=p.y;
  bool cut=false;
  if(frame<12.5){
    float h=sqrt(max(0.,1.-(x*x)/4300.));
    cut=(y>68.-.123*x && y<147.+.012*x-44.*h) || (y>224.-.095*x+28.*h&&y<283.+.026*x) || y>328.-.036*x;
  }else if(frame<17.5){
    cut=(y>93.-.115*(x-222.)&&y<93.+.013*(x-222.)) || (y>236.-.09*(x-494.)&&y<236.+.017*(x-494.));
  }else if(frame>289.5){
    cut=true;
    if(x<71.&&y>19.+.41*x&&y<57.-.19*x)cut=false;
    if(x>520.&&y<36.-.32*(x-520.)+.84*max(0.,x-575.))cut=false;
    if(x<47.&&y>239.-.54*x&&y<255.-.86*x)cut=false;
    if(x<93.&&y>351.-.19*x)cut=false;
    if(x>582.&&y>260.+8.*sin(.09*x)&&y<254.+.52*(x-582.))cut=false;
    if(x>626.&&y>269.&&y<337.)cut=false;
  }else if(frame>264.5){
    vec2 d=(floor(p/6.)+.5)*6.;
    d+=vec2(2.*cos(d.y*.11),3.*sin(d.x*.138));
    if(frame<274.5){
      float k=frame<269.5?.32:1.;
      cut=oval(d,vec2(334,119),vec2(34.,18.)*k)<0.||oval(d,vec2(335,193),vec2(39.,20.)*k)<0.||oval(d,vec2(300,221),vec2(17.,13.)*k)<0.;
    }else if(frame<284.5){
      float k=frame<279.5?1.:1.28;
      cut=oval(d,vec2(327,116),vec2(61,24)*k)<0.||oval(d,vec2(354,175),vec2(26,56)*k)<0.||oval(d,vec2(322,193),vec2(54,30)*k)<0.||oval(d,vec2(276,228),vec2(46,23)*k)<0.||oval(d,vec2(232,201),vec2(14,22)*k)<0.;
      if(k>1.)cut=cut||oval(d,vec2(307,151),vec2(61,75))<0.||oval(d,vec2(257,208),vec2(57,66))<0.||oval(d,vec2(370,224),vec2(30,24))<0.;
    }else{
      vec2 u=d-vec2(318,164);
      float a=atan(u.y,u.x);
      cut=length(u*vec2(.79,1.))<146.+14.*sin(a*6.)+9.*cos(a*11.);
      float stroke=sin(.028*d.x)+.34*sin(.059*d.x);
      cut=cut||abs(u.y+43.+stroke*47.)<max(8.,42.-abs(u.x)*.105)||abs(u.y-90.-stroke*27.)<max(6.,29.-abs(u.x)*.079);
      cut=cut||abs(u.x+u.y*1.1)<30.||abs(u.x-u.y*.95)<21.;
      cut=cut||oval(d,vec2(611,151),vec2(19,18))<0.;
    }
  }
  if(!cut)discard;
  gl_FragColor=vec4(0.);
}`;

export const leader = /* glsl */ `
varying vec2 screen;
uniform float line,offset;
float segment(vec2 p,vec2 a,vec2 b){vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));}
void main(){
  vec2 p=screen*vec2(260.,104.)+vec2(322.,157.-offset);
  vec2 v[14]=vec2[14](vec2(363,237),vec2(374,226),vec2(386,222),vec2(397,211),vec2(412,205),vec2(423,194),vec2(434,188),vec2(457,184),vec2(480,187),vec2(504,183),vec2(528,186),vec2(550,183),vec2(563,185),vec2(574,186));
  float d=100.;
  for(int i=0;i<13;i++) d=min(d,segment(p,v[i],v[i+1]));
  d=max(d-mix(2.8,.04,clamp((p.x-363.)/211.,0.,1.)),574.-212.*pow(line,1.45)-p.x);
  vec2 q=abs(p-vec2(351.5,234.5));
  float box=max(q.x,q.y);
  float ring=max(min(abs(box-10.4)-1.95,box-2.),(p.x+p.y-563.)*.707-39.*line);
  if(line>.35)d=min(d,ring);
  float a=1.-smoothstep(-.38,.58,d);
  gl_FragColor=vec4(1.,.94+.06*a,.85+.15*a,max(a,.075*exp(-abs(d)*.56)));
}`;
