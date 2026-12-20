// 墙面与地面分别投影，墙上各条曲线沿不同相位波动，脚下的投影跟着玩家。
export const studio = /* glsl */ `
varying vec2 screen;
uniform vec2 size, foot;
uniform vec3 red;
uniform float f,horizon;
float bell(vec2 v){ return exp(-dot(v,v)); }
float grid(vec2 q){
  vec2 d=abs(fract(q+.5)-.5)/max(fwidth(q),vec2(.001));
  return exp(-min(d.x,d.y)*.86);
}
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float t=f*.023;
  float settle=smoothstep(14.,65.,f);
  float drift=sin((f-109.)*.023);
  float y=p.y-horizon;
  vec2 a=p-vec2(258.+28.*(1.-settle),horizon-165.);
  float falloff=bell(a/vec2(234,124));
  float vertical=clamp((p.y-62.)/150.,-.6,1.3);
  float phase=10.*drift-5.*vertical+2.*sin(.05*p.y);
  float ax=p.x-249.-phase-(1.-settle)*31.;
  float bx=ax+sign(ax)*max(0.,abs(ax)-128.)*.053;
  float wave=sin((p.x-100.)*.023-.4*drift);
  float row=p.y-46.-6.1*wave-3.4*sin(p.x*.011+.016*p.y)-.84*(horizon-274.);
  row+=max(0.,row-80.)*.08;
  float line=grid(vec2(bx/82.,row/48.));
  vec2 rune=(p-vec2(81.+16.*drift,58.+(p.x-80.)*.24))/vec2(7.,9.);
  rune.x+=.3*rune.y; rune.y+=.82*sin(.39*rune.x+t);
  vec2 c=floor(rune);
  float ink=step(.66,fract(sin(dot(c,vec2(37.14,13.87)))*419.13))*step(abs(c.y),2.)*(1.-smoothstep(16.,38.,abs(c.x-25.)))*settle;
  float shade=falloff*(.59+.4*line+.19*ink)*mix(.55,1.,settle);
  shade*=mix(.8,1.,smoothstep(50.,118.,f));
  if(y>0.){
    float depth=1.+.012*y;
    float fx=(p.x-346.)/depth+9.*sin(y*.115+t)+8.*sin(.03*p.x+.067*y);
    float fy=y/depth+2.4*sin(.019*p.x+t)+1.7*cos(.033*p.x-.07*y);
    float wire=grid(vec2(fx/61.,fy/10.7));
    vec2 code=floor(vec2(fx/5.,fy*1.3));
    float marks=step(.62,fract(sin(dot(code,vec2(14.7,33.8)))*352.6))*step(abs(fy-24.),2.6);
    float pool=bell(vec2((p.x-286.)/246.,(y-76.)/70.));
    shade=pool*(1.06+.33*wire+.17*marks)*mix(.6,1.,settle);
    vec2 e=(p-foot)/vec2(66.,17.);
    shade*=.44+.56*smoothstep(.97,1.03,dot(e,e));
  }
  float vignette=1.-smoothstep(.64,1.41,length((p-vec2(303,157))/vec2(320,255)));
  if(y>0.) vignette=1.-smoothstep(.7,1.48,abs(p.x-299.)/322.);
  vec3 rgb=red*shade*vignette;
  rgb+=vec3(.008,.027,.028)*min(1.,shade*2.)*vignette;
  rgb+=vec3(.21,.16,.095)*bell((p-foot+vec2(15,138))/vec2(112.,108.));
  rgb+=vec3(.15,.176,.028)*bell((p-vec2(482,145))/vec2(101.,77.))*smoothstep(101.,151.,f);
  rgb+=vec3(.107,.114,.114)*bell((p-foot+vec2(143,149))/vec2(56.,60.))*settle;
  gl_FragColor=vec4(pow(clamp(rgb,0.,1.),vec3(2.26)),1.);
}`;

export const leader = /* glsl */ `
varying vec2 screen;
uniform float lineX,ring,offset;
float segment(vec2 p,vec2 a,vec2 b){vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));}
void main(){
  vec2 p=screen*vec2(260.,104.)+vec2(322.,157.-offset);
  vec2 v[14]=vec2[14](vec2(363,237),vec2(374,226),vec2(386,222),vec2(397,211),vec2(412,205),vec2(423,194),vec2(434,188),vec2(457,184),vec2(480,187),vec2(504,183),vec2(528,186),vec2(550,183),vec2(563,185),vec2(574,186));
  float d=100.;
  for(int i=0;i<13;i++) d=min(d,segment(p,v[i],v[i+1]));
  d=max(d-mix(2.8,.04,clamp((p.x-363.)/211.,0.,1.)),lineX-p.x);
  vec2 q=abs(p-vec2(351.5,234.5));
  float box=max(q.x,q.y);
  float frameEdge=max(min(abs(box-10.4)-1.95,box-2.),(p.x+p.y-562.)*.707-36.*ring);
  d=min(d,frameEdge);
  float a=1.-smoothstep(-.38,.58,d);
  gl_FragColor=vec4(1.,.94+.06*a,.85+.15*a,max(a,.04*exp(-abs(d)*.68)));
}`;

// 暖光只落在有深度的角色和兵器上，保留原始皮肤与三叉戟纹理的亮暗关系。
export const lighting = /* glsl */ `
uniform vec2 size,foot;
uniform float f,unit,warmth;
uniform bool tintFork;
vec4 post(vec2 uv){
  vec4 c=texture(sceneColor,uv);
  if(c.a<=0. && f>=18.)return c;
  vec2 p=(uv-.5)*vec2(size.x,-size.y)+vec2(320.,180.);
  vec2 q=(p-foot)/unit;
  if(c.a>0. && texture(sceneDepth,uv).r<.9999 && q.y<1. && q.y>-33. && q.x<13.){
    vec3 src=sqrt(max(c.rgb,vec3(0.)));
    float lum=dot(src,vec3(.28,.55,.17));
    float local=1.-smoothstep(-4.,10.,q.x);
    float head=1.-smoothstep(-24.5,-23.,q.y);
    float key=1.-smoothstep(-20.,-10.,q.y);
    float rim=exp(-abs(q.y+31.)*2.1);
    float power=(.22+1.63*lum)*(.63+local*.49)+.17*key;
    vec3 warm=vec3(1.15,.78,.49)*power+vec3(.22,.19,.17)*lum;
    warm=mix(warm,vec3(1.,.72,.48)*(.18+1.48*lum)+vec3(.21,.068,.012)*rim,head);
    warm+=vec3(.21,.26,.28)*exp(-.2*abs(q.y+18.))*local;
    float metal=1.-smoothstep(1.3,3.9,abs(q.y+13.-q.x*.34));
    if(tintFork && q.x<5. && q.y>-26. && (q.x<-8. || (src.g>src.r && src.r>.12))){
      vec3 copper=mix(vec3(1.45,.42,.22),vec3(1.45,.98,.35),smoothstep(.27,.51,lum));
      vec3 enamel=mix(copper*lum*1.44,src,smoothstep(.58,.83,lum));
      warm=mix(warm,enamel,max(metal,1.-step(-8.,q.x)));
    }
    float white=smoothstep(.76,.96,min(src.r,min(src.g,src.b)));
    vec3 lit=mix(src,clamp(warm,0.,1.),warmth*(1.-white));
    c.rgb=lit*lit;
  }
  // 首次转身的离焦在 f39 前收净，遮罩外始终保持透明。
  if(f<39.){
    float blur=3.8*(1.-smoothstep(9.,39.,f));
    vec4 sum=c*2.;
    for(int i=0;i<8;i++){
      float a=float(i)*.785398;
      sum+=texture(sceneColor,uv+vec2(cos(a),sin(a))*blur/size);
    }
    if(f<18. && (sum.a<9.99 || c.a<1.)) c=sum*.1;
    else c=mix(c,sum*(c.a/max(sum.a,.001)),.4);
  }
  return c;
}`;
