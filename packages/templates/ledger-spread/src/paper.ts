// 全部纹理用纸面坐标生成，纸张转动时磨损、笔触和订线跟随纸张。
export const VERTEX = /* glsl */ `
varying vec2 page;
void main(){
  page=vec2(uv.x,1.-uv.y)*vec2(320.,394.);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const PAPER = /* glsl */ `
varying vec2 page;
uniform float side,vertical,cover,entry,metrics,stain;
uniform vec3 ink;
float grain(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(grain(a),grain(a+vec2(1,0)),f.x),mix(grain(a+vec2(0,1)),grain(a+1.),f.x),f.y);
}
float box(vec2 p,vec2 h){vec2 d=abs(p)-h;return max(d.x,d.y);}
float edge(vec2 d,float cut){return min(min(d.x,d.y),.7071*(d.x+d.y-cut));}
vec3 fire(vec2 p){
  vec2 q=floor(p/7.5);
  float spark=grain(q);
  // 两个偏心火舌，白芯向下收尖，外侧保留金黄碎边。
  float hot=4.6*exp(-abs(q.x+3.5)*.57)+4.2*exp(-abs(q.x-2.8)*.72);
  float flame=q.y*.85-1.8+hot+1.25*sin(q.x*1.31)+3.7*(spark-.38);
  flame-=max(0.,abs(q.x+.5)-5.)*.34;
  if(abs(q.x+.5)<1.&&q.y< -5.)flame+=5.*spark;
  if(q.y>3.&&q.y<8.&&abs(q.x+.5)<3.5)flame+=2.1;
  if(q.y>0.&&q.y<4.&&q.x< -8.)flame+=max(0.,3.6-abs(q.x+10.));
  if(q.y< -7.&&abs(q.x+.5)>1.)flame=min(flame,.2);
  if(abs(q.x+.5)+abs(q.y+.5)>10.&&q.y>0.)flame=min(flame,3.6);
  if(flame< -5.5)return vec3(68,1,5);
  if(flame< -3.7)return vec3(111,1,5);
  if(flame< -1.8)return vec3(164,21,1);
  if(flame< .3)return vec3(230,85,0);
  if(flame< 1.6)return vec3(255,159,0);
  if(flame< 3.2)return vec3(255,212,8);
  if(flame< 4.6)return vec3(255,245,92);
  return vec3(255,255,252);
}
vec3 binding(vec2 p,vec2 d,float rim){
  vec3 c=mix(vec3(121,38,26),vec3(89,26,18),p.y/394.);
  c+=vec3(5.,1.,1.)*exp(-abs(p.y-185.)/88.);
  c+=vec3(4.,2.,1.)*(noise(p/60.)-.5);
  c*=.94+.06*smoothstep(3.,22.,rim);
  c*=.27+.73*smoothstep(.5,5.,rim);
  if(d.x<5.&&grain(floor(p/vec2(1.5,12.)))>.84)c*=.65;
  if(cover<1.5){
    vec2 buckle=p-vec2(159.,157.);
    if(buckle.y>10.&&buckle.y<21.)c*=.76;
    if(buckle.y>=-11.&&buckle.y<18.)c=vec3(145,24,35);
    if(buckle.y>=-11.&&buckle.y<10.)c=vec3(237,16,61);
    c*=.61+.39*smoothstep(0.,6.,box(buckle-vec2(2.7,2.5),vec2(22.)));
    if(box(buckle,vec2(21.6,22.4))<=0.)c=vec3(255,192,8);
    vec2 badge=p-vec2(158.,277.);
    if(abs(badge.x)+abs(badge.y)<90.)c=fire(badge);
  }
  return c;
}
// 宽笔触交叠成斑，纸纹沿各自的落笔方向断开。所有噪声都固定在纸面坐标里。
float dab(vec2 q,vec2 radius){return (length(q/radius)-1.)*min(radius.x,radius.y);}
vec3 brush(vec3 c,vec2 p){
  if(stain<.001)return c;
  vec2 q=(p-vec2(160.,metrics>.5?177.:197.))/stain;
  if(metrics>.5)q/=.78;
  if(max(abs(q.x),abs(q.y))>165.)return c;
  float r=dab(q-vec2(0.,7.),vec2(96.,94.));
  vec2 right=vec2(q.x+.32*q.y,q.y-.18*q.x);
  vec2 left=vec2(q.x-.22*q.y,q.y+.32*q.x);
  r=min(r,dab(right-vec2(71.,-17.),vec2(39.,85.)));
  r=min(r,dab(left+vec2(71.,18.),vec2(35.,83.)));
  r=min(r,dab(left+vec2(82.,58.),vec2(21.,40.)));
  r=min(r,dab(right-vec2(91.,-19.),vec2(21.,59.)));
  r=min(r,dab(q-vec2(-50.,66.),vec2(43.,43.)));
  r=min(r,dab(left-vec2(59.,56.),vec2(42.,56.)));
  // 上下两处笔锋略偏心，左下和右侧各留一道弯曲的纸白。
  float tip=abs(q.x-(q.y<0.?-8.:5.))-.31*(154.-abs(q.y));
  r=min(r,max(tip,abs(q.y)-(q.y<0.?146.:114.)));
  r=min(r,dab(q-vec2(-8.,-123.),vec2(14.,29.)));
  vec2 dir=abs(q.x)>65.?vec2(q.x,q.y-.24*q.x):vec2(q.y,q.x+.16*q.y);
  float fiber=noise(dir/vec2(8.,1.15));
  float grit=grain(floor(q*.92));
  r+=12.*(noise(q/12.)-.5)+8.*(noise(q/4.)-.5)+8.*(fiber-.5)+4.*(grit-.5);
  float gap=max(abs(q.x+46.+.21*(q.y-64.))-.107*(q.y-63.),64.-q.y);
  gap=min(gap,max(abs(q.y+.47*(q.x-87.)-7.)-.23*(q.x-80.),81.-q.x));
  r=max(r,-gap+1.6*(fiber-.5));
  float alpha=1.-smoothstep(-8.,4.,r);
  float pigment=noise(q/22.)+.47*(noise(q/5.)-.5)+.38*(noise(q/1.3)-.5);
  vec3 ochre=mix(vec3(242,206,158),vec3(204,157,103),pigment+.001*q.x);
  ochre+=(grit-.5)*vec3(34,44,53)+vec3(14,16,19)*(fiber-.5);
  ochre-=vec3(41,56,57)*smoothstep(.68,.95,noise(q/2.4))*step(.55,grit);
  return mix(c,ochre,alpha*(.96-.15*step(.95,grit)));
}
vec3 panel(vec3 c,vec2 p){
  vec2 q=p-vec2(159.,278.5);
  vec2 d=abs(q)-vec2(90.,47.);
  float dist=max(d.x,d.y);
  c*=1.-.23*exp(-max(0.,dist)*.176);
  float k=d.x>d.y?q.y:q.x;
  float rag=grain(vec2(floor(k/3.),sign(q.x+q.y)));
  float t=dist+floor(3.*rag)-.5;
  if(t<1.1)c=vec3(151.,131.,104.);
  if(t<-.4)c=vec3(214.,189.,150.)+vec3(2.,2.,3.)*(noise(q/13.)-.5);
  if(t<0.&&t> -6.&&grain(vec2(floor((k+t*.64)/1.5),2.))>.935)c*=.76;
  return c;
}
// 页首的阶梯折花与页脚的空心菱形均以中线为轴。
bool flourish(vec2 p){
  vec2 q=floor(vec2(min(p.x,320.-p.x)-35.,p.y-29.)/3.8);
  bool corner=false;
  if(q.x>=0.&&q.x<=15.&&q.y>=0.&&q.y<=15.){
    corner=(q.x==0.&&q.y>=11.)||(q.y==10.&&q.x<=2.)||(q.x==2.&&q.y>=8.&&q.y<10.)
      ||(q.y==7.&&q.x<=2.)||(q.y>=1.&&q.y<=6.&&abs(q.x+q.y-7.)<=.1)||(q.y>=1.&&q.y<=7.&&q.x+q.y==8.)
      ||(q.x>=6.&&q.x<=8.&&abs(q.y-q.x+5.5)<1.)||(q.x>=8.&&q.x<=11.&&abs(q.y+q.x-11.5)<1.)
      ||(q.y==0.&&q.x>=11.);
  }
  vec2 b=abs(p-vec2(160.,348.));
  bool rule=b.x>17.&&b.x<124.&&b.y<1.45;
  vec2 g=floor(b/2.55);
  bool diamond=g.x+g.y==3.||g.x+g.y==0.||((g.x==7.-g.y||g.x==6.-g.y)&&g.y<3.);
  return corner||rule||diamond;
}
vec3 leaf(vec2 p,vec2 d,float rim){
  float light=exp(-length((p-vec2(160.,0.))/103.));
  vec3 c=vec3(108.,35.,26.)+light*vec3(65.,57.,16.);
  c*=.43+.57*smoothstep(0.,7.,rim);
  vec2 paper=d-vec2(15.,15.);
  if(vertical<.5)paper.x+=side*(p.x<160.?1.:-1.);
  float bound=edge(paper,10.);
  vec2 s=vertical>.5?vec2(side>0.?p.y:394.-p.y,p.x):vec2(side>0.?p.x:320.-p.x,p.y);
  vec2 span=vertical>.5?vec2(394.,320.):vec2(320.,394.);
  float outer=span.x-s.x-16.;
  float base=span.y-s.y-15.;
  if(outer<16.&&grain(floor(s.yx/vec2(19.,2.)))>.96)c*=.67;
  if(s.x<4.)c*=.7;
  if(bound<0.)return c*(1.-.34*exp(bound*.6));
  vec2 tile=floor(p/vec2(17.,14.));
  float warm=smoothstep(.38,.94,length((p-vec2(159.,193.))/vec2(172.,205.))+.12*(grain(tile)-.6));
  c=mix(vec3(255,247,239),vec3(252,239,221),warm);
  c+=vec3(1.,1.,2.)*(noise(p/27.)-.5)+vec3(2.,3.,4.)*(grain(tile)-.5);
  c+=light*vec3(0.,3.,-3.);
  vec2 patchCenter=side<0.?vec2(122.,65.):vec2(128.,339.);
  c+=vec3(1.,5.,13.)*exp(-length((p-patchCenter)/vec2(88.,41.)));
  c-=vec3(1.,3.,6.)*smoothstep(.58,.92,warm);
  if(side<0.&&outer<6.)c-=vec3(18.,32.,38.)*(1.-outer/6.);
  c-=vec3(39.,48.,51.)*exp(-bound*.48);
  if(outer<12.){
    float line=grain(floor(vec2(outer*.8,s.y/13.)));
    c-=vec3(52.,63.,68.)*(1.-outer/12.)*step(.34,line);
  }
  if(outer+base<45.){
    // 翻起的三角纸角压住下面两道磨损线，浅色面留在折痕内侧。
    vec2 g=floor(vec2(outer,base)/2.);
    float fold=g.x+g.y;
    if(fold<11.)c=vec3(222,197,171)+grain(floor(s/2.))*18.;
    if(fold==11.||fold==8.)c=vec3(185,150,124);
    if(fold<8.)c*=.84;
    if(fold>=12.&&max(g.x,g.y)<=10.){
      c=vec3(255,247,236);
      if(max(g.x,g.y)==10.||max(g.x,g.y)==9.&&min(g.x,g.y)<7.)c=vec3(198,168,142);
    }
    if(abs(fold-7.)<1.&&mod(g.x,2.)<1.)c*=.66;
  }
  if(outer+s.y-15.<19.&&mod(floor(outer/2.)+floor(s.y/2.),2.)<1.)c*=.9;
  if(abs(outer-51.)<1.4&&s.y<19.||abs(outer-170.)<1.&&base<2.)c*=.45;
  float stitch=mod(s.y-32.,26.5);
  float needle=s.x-21.;
  if(s.y>=32.&&base>25.&&stitch<20.){
    if(abs(needle-(stitch<4.||stitch>15.5?2.:0.))<2.25)c=vec3(181,27,32);
  }
  if(base<24.&&abs(abs(needle-1.)-floor(1.+(23.-base)/6.))<2.25)c=vec3(171,22,31);
  if(entry>.5){
    if(side<0.)c=brush(c,p);
    else {
      if(metrics<.5)c=panel(c,p);
      if(flourish(p-vec2(1.4,1.6)))c*=.75;
      if(flourish(p))c=ink;
    }
  }
  return c;
}
void main(){
  vec2 d=min(page,vec2(320.,394.)-page);
  float rim=edge(d,cover>.5?15.:12.);
  if(rim<0.)discard;
  vec3 c=cover>.5?binding(page,d,rim):leaf(page,d,rim);
  c=clamp(c/255.,0.,1.);
  gl_FragColor=vec4(mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c)),1.);
  #include <colorspace_fragment>
}`;
