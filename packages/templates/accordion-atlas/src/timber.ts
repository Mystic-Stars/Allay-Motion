// 木板落稳时才开始回摆，木缝和下沿绕同一中心旋转。
export const timber = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage;
uniform float uEdge, uAngle, uPhase;
uniform bool uLoaded,uCorner;
uniform vec2 uTop,uInside,uBottom;
float edgeDistance(vec2 a, vec2 b, vec2 q) {
  vec2 side=b-a;
  return dot(q-a,vec2(-side.y,side.x))/max(.001,length(side));
}
uniform sampler2D uMap;
void main(){
  vec2 p=(vUv-.5)*vec2(uStage.x,-uStage.y)*360./uStage.y;
  if(uCorner){
    vec2 q=(vUv-.5)*vec2(uStage.x,-uStage.y)/min(uStage.x/640.,uStage.y/360.);
    float side=edgeDistance(uTop,uBottom,q);
    float inner=min(edgeDistance(uBottom,uInside,q),edgeDistance(uInside,uTop,q));
    if(side>=0. && inner>=-3.){
      float stitch=mod(floor((q.x+q.y*.23)/7.),7.);
      float lip=stitch<1.?10.:stitch<3.?5.:2.;
      vec3 paper=inner<lip?vec3(.31,.205,.127):vec3(.646,.493,.294);
      if(side<7.)paper*=1.2;
      paper*=1.-.34*smoothstep(40.,245.,q.y);
      gl_FragColor=vec4(paper,1.);
      return;
    }
    if(side>=0. || q.x<uTop.x-24. || q.y>uBottom.y)discard;
  }
  float c=cos(uAngle), s=sin(uAngle);
  vec2 local=mat2(c,-s,s,c)*vec2(p.x,p.y-uEdge);
  if(local.y>0.) discard;
  vec2 uv=vec2(local.x,-local.y-uEdge+uPhase)/297.+vec2(.506,1.053);
  vec4 wood=textureGrad(uMap,fract(uv),dFdx(uv),dFdy(uv));
  float row=mod(floor(uv.y*16.),4.);
  vec3 color=vec3(.41,.20,.063)*(row<1.?.57:1.);
  if(uLoaded)color=mix(color,wood.rgb*vec3(2.22,2.09,1.57),wood.a);
  float vignette=1.-.78*smoothstep(.58,1.36,length(p/vec2(320.,180.)));
  gl_FragColor=vec4(color*vignette,1.);
}`;
