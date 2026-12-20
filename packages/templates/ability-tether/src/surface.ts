export const MASK = /* glsl */ `
varying vec2 screen;
uniform float radius,aspect;
uniform vec2 exitCenter;
uniform bool closing;
void main(){
  vec2 center=closing?exitCenter:vec2(.4833,.5);
  vec2 scale=vec2(aspect,1.);
  float d=length((screen-center)*scale)*734.30239/length(scale);
  // 揭幕圆心偏左，最远角比半对角线更远。窄幅按实际最远角补齐。
  float farCorner=length(max(center,1.-center)*scale)*734.30239/length(scale);
  float reach=radius+max(0.,farCorner-372.)*smoothstep(352.,372.,radius);
  if(closing?d>radius:d<reach)discard;
  gl_FragColor=vec4(0.);
}`;
export const WALL = /* glsl */ `
varying vec2 screen;
uniform float frame,aspect;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  vec2 axis=p*vec2(.00365,.00332)-vec2(0.,.435);
  float light=exp(-dot(axis,axis));
  vec3 c=vec3(71.,46.,181.)*light+vec3(.5,0.,3.);
  c+=vec3(6.,3.,15.)*exp(-dot(p/vec2(134.,256.),p/vec2(134.,256.)));
  float a=frame*.0036;
  vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
  vec2 tile=floor(q/103.);
  float turn=fract(dot(tile,vec2(.35,.73)))*6.283;
  vec2 u=abs(mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*(fract(q/103.)-.5));
  float kind=fract(dot(tile,vec2(.46,.39))+.22);
  float mark=max(abs(u.x-.29),u.y-.3);
  if(kind<.35)mark=min(mark,max(abs(u.y-.32),u.x-.11));
  else if(kind<.68)mark=min(max(abs(u.y-.2),u.x-.28),max(u.x,u.y-.32));
  else mark=min(max(abs(u.x+u.y-.32)*.707,u.x-.23),max(abs(u.x-.31),u.y-.07));
  c+=vec3(10.,6.,20.)*(.24+light)*(1.-smoothstep(.029,.078,mark));
  vec2 delta=p+vec2(200.,2.);
  vec2 halo=vec2(delta.x+.265*delta.y,delta.y);
  c+=vec3(61.,54.,9.)*exp(-dot(halo/vec2(44.,106.),halo/vec2(44.,106.)))*smoothstep(24.,53.,frame);
  c+=vec3(62.,0.,39.)*exp(-dot((halo+vec2(0.,111.))/42.,(halo+vec2(0.,111.))/42.))*smoothstep(37.,63.,frame);
  c/=255.;
  gl_FragColor=vec4(pow((max(c,vec3(0.))+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;
export const PANEL = /* glsl */ `
varying vec2 screen;
uniform float halfHeight,side,radius;
void main(){
  vec2 p=(screen-.5)*vec2(150.,188.);
  if(abs(p.y)>halfHeight)discard;
  float edge=min(75.-abs(p.x),halfHeight-abs(p.y));
  vec3 c=mix(vec3(73.,59.,57.),vec3(65.,54.,45.)-vec3(12.,10.,14.)*screen.x,side);
  c+=vec3(1.,0.,7.)*smoothstep(0.,100.,p.y);
  if(edge<2.8)c=mix(vec3(251.,226.,73.),vec3(195.,168.,29.),screen.x);
  vec2 q=abs(p-vec2(0.,min(24.,halfHeight*.45)));
  float d=q.x+q.y;
  if(d<radius)c=mix(c,vec3(255.),.23);
  if(d<radius*.7)c*=mix(1.,.32,smoothstep(50.,54.,radius));
  if(max(q.x,q.y)<min(8.,radius*.17)&&min(q.x,q.y)<2.&&radius>7.)c=vec3(240.,39.,219.);
  if(abs(d-radius)<2. && radius>0.)c=mix(vec3(255.),vec3(187.),side);
  if(abs(max(q.x,q.y)-radius)+min(q.x,q.y)<7. && radius>0.)c=vec3(228.,37.,212.);
  gl_FragColor=vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;
