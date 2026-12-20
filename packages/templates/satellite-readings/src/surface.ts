import { wipeCenter, wipeSlope } from './layout';

const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect,span;
vec3 lin(vec3 c){
  vec3 t=max(c,vec3(0.))/255.;
  return mix(t/12.92,pow((t+.055)/1.055,vec3(2.4)),step(vec3(.04045),t));
}
`;
export const ROOM = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  vec2 v=p-vec2(460.5,174.);
  vec3 c=mix(vec3(51.,0.,51.),vec3(16.,0.,15.),pow(screen.y,2.15));
  c*=1.-.29*smoothstep(.26,.51,abs(screen.x-.5));
  c+=vec3(40.,10.,54.)*exp(-dot(v,v)/12800.)*smoothstep(8.,29.,f);
  float spread=mix(.30,.56,smoothstep(12.,18.,f));
  spread=mix(spread,.78,smoothstep(18.,24.,f));
  spread=mix(spread,1.,smoothstep(24.,44.,f));
  float w=(70.+.40*(186.-v.y))*spread;
  float beam=1.-smoothstep(w-.5,w+.5,abs(v.x));
  c+=smoothstep(7.,14.,f)*beam*vec3(204.,16.,225.)*pow(clamp(v.y/186.,0.,1.),1.36);
  c+=vec3(65.,0.,78.)*exp(-abs(abs(v.x)+abs(v.y)-95.)*.035)*exp(-abs(v.x+v.y-(f-61.)*13.)*.025);
  gl_FragColor=vec4(lin(c),1.);
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  if(abs(p.x-${wipeCenter}+${wipeSlope}*(p.y-180.))<span)discard;
  gl_FragColor=vec4(0.);
}`;
