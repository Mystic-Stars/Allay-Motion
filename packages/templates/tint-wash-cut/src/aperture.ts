import type { SetupContext } from '@allay/template-sdk';
import { bool, num } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';

// 圆窗先写近端深度。直接使用裁剪空间，场景换透视镜头时仍覆盖整个输出。
const vertex = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = vec4(uv * 2. - 1., -1., 1.);
}`;
const fragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage;
uniform float uRadius,uBand;
uniform bool uVertical,uReturning;
void main(){
  vec2 c=(vUv-.5)*uStage;
  vec2 cell=(uVertical?vec2(6.,10.67):vec2(10.67,6.))*uStage.y/360.*uBand/36.;
  vec2 q=uBand>0.?(floor(c/cell)+.5)*cell:c;
  // 半径曲线以 640 × 360 的设计像素为单位，台阶宽度只改变格心。
  float r = length(q) * length(vec2(640., 360.)) / length(uStage);
  if(uReturning ? r>=370.-uRadius : r<=uRadius)discard;
  gl_FragColor=vec4(0.);
}`;

export function aperture(ctx: SetupContext) {
  const returning = bool(ctx.params.returning, false);
  const uRadius = { value: 0 }, uReturning = { value: false };
  const mask = shaderQuad(ctx, {
    vertex, fragment, renderOrder: -1000,
    uniforms: {
      uRadius, uReturning, uBand: { value: num(ctx.params.band, 36) },
      uVertical: { value: ctx.params.axis === 'vertical' },
    },
  });
  // 与实体和结构网格共用深度缓冲。必须在不透明和透明两组模型之前绘制。
  mask.material.transparent = false;
  mask.material.colorWrite = false;
  mask.material.depthWrite = mask.material.depthTest = true;
  mask.material.depthFunc = ctx.THREE.AlwaysDepth;
  return {
    update(visible: boolean, full: boolean, closing: boolean, radius: number) {
      mask.mesh.visible = visible && !full;
      uReturning.value = returning && closing;
      uRadius.value = radius;
    },
    dispose: mask.dispose,
  };
}
