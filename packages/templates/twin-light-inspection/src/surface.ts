const UV = /* glsl */ `
varying vec2 screen;
uniform float aspect;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
uniform float f,first,second;
float glow(vec2 v){return exp(-dot(v,v));}
float lamp(vec2 q,float side){
  // 灯锥在画外继续延伸，底边不截断。两灯共用顶点宽度，向左右微偏。
  float y=clamp((q.y+78.)/258.,0.,1.);
  float halfWidth=98.+.36*(180.-q.y);
  float cone=1.-smoothstep(halfWidth-.7,halfWidth+.7,abs(q.x-side*1.8));
  return cone*y;
}
void main(){
  vec2 q=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect));
  vec2 p=q+vec2(320.,180.);
  vec2 u=p+vec2(18.,26.);u.x+=mod(floor(u.y/66.),2.)*66.;
  vec2 b=floor(mod(u,vec2(132.,66.))/8.25);
  float grain=fract(dot(floor(u/8.25),vec2(.413,.197)));
  // 上排短高光，左侧立边，底部两阶背光。砖缝也受两侧紫光影响。
  vec3 c=vec3(45.,26.,54.);
  if(b.y==5.||b.x==14.)c=vec3(40.,20.,49.);
  if(b.y>=6.||b.x==15.)c=vec3(36.,16.,44.);
  if((b.x==1.&&b.y<6.)||(b.y==1.&&b.x>1.&&b.x<14.))c=vec3(51.,33.,62.);
  if(b.x==0.||b.y==0.)c=vec3(32.,11.,39.);
  if((b.x==2.&&b.y==5.)||(b.x==11.&&b.y==3.)||(b.x==6.&&b.y==6.))c-=vec3(5.);
  c+=vec3(4.,3.,5.)*(grain-.5);
  c+=vec3(25.,0.,30.)*glow((q-vec2(-236.,98.))/vec2(91.,132.));
  c+=vec3(25.,0.,31.)*glow((q-vec2(232.,-84.))/vec2(94.,142.));
  c*=1.-.71*smoothstep(.37,.729,length((screen-.5)*vec2(1.08,.94)));
  float warm=lamp(q,-1.)*first+lamp(q,1.)*second;
  c+=vec3(59.,48.,1.)*warm;
  c+=vec3(39.,24.,0.)*exp(-length((q-vec2(0.,-119.))/vec2(81.,21.)))*smoothstep(31.,48.,f);
  vec2 a=abs(q-vec2(1.5,1.5));vec2 d=vec2(307.,167.)-a;
  float border=min(d.x,d.y);
  float fade=1.-smoothstep(7.,300.,abs(q.x));
  vec3 gold=mix(vec3(95.,52.,26.),vec3(255.,169.,55.),fade);
  vec2 cap=abs(vec2(a.x,a.y-166.));
  vec2 lip=abs(vec2(a.y,a.x-306.));
  bool horizontal=d.y<d.x&&a.x>19.&&abs(a.x-157.)>1.6;
  bool vertical=d.x<=d.y&&a.y>10.&&abs(a.y-96.)>1.6;
  bool rails=border>0.&&border<3.&&(horizontal||vertical)&&max(d.x,d.y)>7.;
  bool ends=cap.x>15.&&cap.x<22.&&cap.y<5.&&(cap.x>18.||cap.y>2.);
  bool diamond=(cap.x<1.7&&abs(cap.y-6.7)<1.7)||(abs(cap.x-6.7)<1.7&&cap.y<1.7)||(abs(cap.x-3.4)<1.7&&abs(cap.y-3.4)<1.7);
  bool sides=(lip.x<1.7&&lip.y<1.7)||(lip.x>5.&&lip.x<12.&&lip.y<5.&&(lip.x>8.||lip.y>2.));
  bool corner=(max(d.x,d.y)<10.&&max(d.x,d.y)>7.&&border>0.)||(border>0.&&max(d.x,d.y)<3.);
  if(rails||ends||diamond||sides||corner)c=gold;

  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
uniform float edge,centerY;
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect));
  if(distance(p,vec2(0.,centerY-180.))<centerY-edge)discard;
  gl_FragColor=vec4(0.);
}`;
