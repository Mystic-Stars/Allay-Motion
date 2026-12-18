const UV = /* glsl */ `
varying vec2 screen;
uniform float aspect,edge;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
uniform float power,pool;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  float fade=1.-smoothstep(.69,1.37,length((screen-.5)*vec2(2.32,1.53)));
  vec3 c=mix(vec3(9.,10.,20.),vec3(35.,39.,59.),fade);
  // 参考光束从 y110 向下渐亮，到画面底边收成约 192 宽。
  float y=clamp((p.y+70.)/250.,0.,1.);
  float reach=(96.+(180.-p.y)*.36)*pool/72.;
  float cone=1.-smoothstep(reach-1.,reach+.25,abs(p.x));
  c+=cone*power*y*vec3(60.,120.,145.);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  float radius=610.-edge;
  if(distance(p,vec2(320.,610.))<radius)discard;
  gl_FragColor=vec4(0.);
}`;
