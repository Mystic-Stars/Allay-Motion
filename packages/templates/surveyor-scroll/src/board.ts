import { GLSL_COMMON } from '../../_lib/src/shader-kit';

// 上方落下、回摆，退场时整块木板向下滑出。纹理和裁剪线共用局部坐标。
export const board = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform sampler2D uWood;
uniform bool uGrain;
uniform float uEdge,uAngle,uOffset,uUnit;
void main(){
  vec2 p=(vUv-.5)*vec2(uStage.x,-uStage.y)/uUnit;
  vec2 q=rot2(-uAngle)*(p-vec2(0.,uEdge+uOffset));
  if(q.y>0. || p.y<uOffset-uStage.y/(2.*uUnit))discard;
  vec2 tile=vec2(q.x,-q.y)/280.+vec2(.03,.164+.135*smoothstep(187.,209.,uEdge));
  vec4 plank=textureGrad(uWood,fract(tile),dFdx(tile),dFdy(tile));
  vec3 c=mix(vec3(.25,.124,.048),plank.rgb*vec3(1.65,1.62,1.53),uGrain?plank.a:0.);
  float vig=smoothstep(.4,1.4,length(p/vec2(320.,180.)));
  gl_FragColor=vec4(c*(1.-mix(.59,.37,smoothstep(153.,209.,uEdge))*vig),1.);
}`;
