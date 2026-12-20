// 木板和折图分别按自己的比例取样。折角与正面在同一片元中裁切，避免边缘漏出第二层木纹。
import { GLSL_NOISE } from '../../_lib/src/shader-kit';

export const timber = /* glsl */ `
uniform vec2 uStage, uOrigin;
uniform float uEdge, uAngle, uPeriod;
uniform bool uLoaded;
uniform sampler2D uMap;
varying vec2 vPos;
void main(){
  vec2 p=vPos*vec2(1.,-1.)*360./uStage.y;
  float c=cos(uAngle), s=sin(uAngle);
  mat2 local=mat2(c,-s,s,c);
  if((local*vec2(p.x,p.y-uEdge)).y>0.)discard;
  vec2 uv=local*(p-uOrigin)*vec2(1.,-1.)/uPeriod+vec2(.375,.75);
  float row=mod(floor(uv.y*16.),4.);
  vec3 color=vec3(.41,.20,.063)*(row<1.?.57:1.);
  if(uLoaded){
    vec4 wood=textureGrad(uMap,fract(uv),dFdx(uv),dFdy(uv));
    color=mix(color,wood.rgb*vec3(2.22,2.05,1.52),wood.a);
  }
  // r1 的四角比片中偏亮，沿归一化半径拟合明暗并保留木色。
  float d=length(p/vec2(320.,180.));
  float vignette=1.-.38*smoothstep(.37,1.08,d)-.46*smoothstep(.77,1.49,d);
  gl_FragColor=vec4(color*vignette,1.);
}`;

export const paper = /* glsl */ `
${GLSL_NOISE}
varying vec2 vPos;
uniform sampler2D uImage;
uniform vec2 uCenter,uTop,uInside,uBottom;
uniform vec4 uCrop;
uniform float uUnit,uTilt,uScale,uCount,uFold;
uniform bool uCorner,uTerrain;
float edgeDistance(vec2 a, vec2 b, vec2 q) {
  vec2 side=b-a;
  return dot(q-a,vec2(-side.y,side.x))/max(.001,length(side));
}
void main(){
  vec2 p=vPos*vec2(1.,-1.)/uUnit;
  float c=cos(uTilt),s=sin(uTilt);
  vec2 q=mat2(c,s,-s,c)*(p-uCenter)/uScale;
  if(uCorner){
    float side=edgeDistance(uTop,uBottom,p);
    float inner=min(edgeDistance(uBottom,uInside,p),edgeDistance(uInside,uTop,p));
    if(side<0.)discard;
    if(inner>=-2.5){
      float tooth=rand1(int(floor((p.x+p.y*.23)/5.)),31u);
      float lip=tooth<.13?10.:tooth<.45?5.:2.;
      vec3 back=inner<lip ? vec3(.31,.205,.127) : vec3(.646,.493,.294);
      if(side<7.)back*=1.2;
      gl_FragColor=vec4(back*(1.-.34*smoothstep(40.,245.,p.y)),1.);
      return;
    }
  }
  vec2 b=abs(q);
  float along = b.x-258. > b.y-152. ? q.y+sign(q.x)*210. : q.x+sign(q.y)*530.;
  float tooth=floor(rand1(int(floor(along/5.)),14u)*3.);
  float wave=round(2.6*sin(along*.052)+1.1*sin(along*.1));
  float edge=max(b.x-256.,b.y-151.)+wave;
  float nick=tooth>1.?3.:0.;
  float d=edge+nick;
  if(d>=0.){
    float shade=1.-smoothstep(-3.,15.,edge-q.y*.043);
    if(shade<.001)discard;
    gl_FragColor=vec4(.016,.009,.004,shade*.8);
    return;
  }
  float cut=max(b.x-238.,b.y-134.)+wave+nick;
  vec3 color=(d > -5. || (tooth < .5 && d > -9.)) ? vec3(.274,.186,.119) : vec3(.614,.464,.295);
  if(cut<0.){
    vec2 uv=uTerrain ? .5+(q/.955+vec2(5.,0.))/vec2(522.,335.)
                     : mix(uCrop.xy,uCrop.zw,q/vec2(486.,278.)+.5);
    vec4 tex=texture2D(uImage,clamp(vec2(uv.x,1.-uv.y),0.,1.));
    if(uTerrain){
      float coast=smoothstep(115.,175.,length(q-vec2(-8.,7.)));
      tex.rgb*=mix(vec3(.97,.958,.963),vec3(1.014,.969,.934),coast);
    }
    color=mix(color,tex.rgb,tex.a);
    color*=1.-uFold*.056*abs(2.*fract((q.x/476.+.5)*uCount)-1.);
  }
  gl_FragColor=vec4(color,1.);
}`;
