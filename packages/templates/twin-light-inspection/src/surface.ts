const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,edge;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect))+vec2(320.,180.);
  vec2 q=p-vec2(320.,180.);
  vec2 u=p+vec2(18.,26.);u.x+=mod(floor(u.y/66.),2.)*66.;
  vec2 b=floor(mod(u,vec2(132.,66.))/8.25);
  float grain=fract(dot(floor(u/16.5),vec2(.413,.197)));
  vec3 c=mix(vec3(45.,27.,55.),vec3(35.,12.,40.),floor(b.y*.5)/3.);
  if(b.x==15.||b.y==7.)c=vec3(37.,15.,42.);
  if(b.x==1.&&b.y<6.||b.y==1.&&b.x>1.&&b.x<14.)c=vec3(50.,33.,62.);
  if(b.x==0.||b.y==0.)c=vec3(32.,10.,38.);
  if(b.x==2.&&b.y==5.||b.x==11.&&b.y==3.||b.x==6.&&b.y==6.)c-=vec3(4.);
  c+=vec3(4.,3.,5.)*(grain-.5);
  c+=vec3(27.,1.,35.)*exp(-length((q-vec2(-213.,109.))/vec2(86.,114.)));
  c+=vec3(27.,1.,36.)*exp(-length((q-vec2(223.,-93.))/vec2(85.,126.)));
  c*=1.-.76*smoothstep(.32,.7,length(screen-.5));
  vec2 a=abs(q-vec2(1.5,1.5));vec2 d=vec2(307.,167.)-a;
  float border=min(d.x,d.y);
  float fade=1.-smoothstep(7.,300.,abs(q.x));
  vec3 gold=mix(vec3(100.,50.,16.),vec3(255.,169.,48.),fade);
  vec2 cap=abs(vec2(a.x,a.y-166.));
  vec2 lip=abs(vec2(a.y,a.x-306.));
  bool rails=border>0.&&border<3.&&abs(a.x-157.)>1.6&&a.x>19.&&a.y>10.&&max(d.x,d.y)>7.;
  bool ends=cap.x>15.&&cap.x<22.&&cap.y<5.&&(cap.x>18.||cap.y>2.);
  bool diamond=(cap.x<1.7&&abs(cap.y-6.7)<1.7)||(abs(cap.x-6.7)<1.7&&cap.y<1.7)||(abs(cap.x-3.4)<1.7&&abs(cap.y-3.4)<1.7);
  bool sides=(lip.x<1.7&&lip.y<1.7)||(lip.x>5.&&lip.x<12.&&lip.y<5.&&(lip.x>8.||lip.y>2.));
  bool corner=(max(d.x,d.y)<10.&&max(d.x,d.y)>7.&&border>0.)||(border>0.&&max(d.x,d.y)<3.);
  if(rails||ends||diamond||sides||corner)c=gold;
  c+=vec3(49.,28.,0.)*exp(-length((q-vec2(0.,-119.))/vec2(83.,21.)))*smoothstep(31.,48.,f);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  if(p.y>edge+.00119*(p.x-320.)*(p.x-320.))discard;
  gl_FragColor=vec4(0.);
}`;
