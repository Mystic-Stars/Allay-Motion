const UV = /* glsl */ `
varying vec2 screen;
uniform float aspect,edge,centerY;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
uniform float power,pool;
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect));
  float fade=1.-smoothstep(.68,1.385,length((screen-.5)*vec2(2.17,1.51)));
  vec3 c=mix(vec3(11.,10.,23.),vec3(37.,39.,60.),fade);
  // 参考光束从 y118 向下渐亮，到画面底边收成约 192 宽。
  float y=clamp((p.y+62.)/242.,0.,1.);
  float reach=(96.+(180.-p.y)*.366)*pool/72.;
  float cone=1.-smoothstep(reach-1.,reach+.25,abs(p.x));
  c+=cone*power*y*vec3(59.,119.,144.);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(aspect*360.,640./aspect));
  if(distance(p,vec2(0.,centerY-180.))<centerY-edge)discard;
  gl_FragColor=vec4(0.);
}`;
