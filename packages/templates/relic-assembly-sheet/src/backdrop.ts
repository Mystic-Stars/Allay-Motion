import type { SetupContext } from '@allay/template-sdk';
import { archAt } from './arch';
import { lighting, lightingFragment } from './lighting';

// 舞台坐标映射到以画面中心为原点的 1920×1080，纵轴向下。
const vertex = /* glsl */ `
uniform vec2 uStage;
varying vec2 vP;
void main() {
  vP = position.xy * vec2(1920., -1080.) / uStage;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

// 两个材质共用同一条弧和同一组实时参数，防止快速收起时遮罩与底板分离。
const arch = /* glsl */ `
uniform vec2 uRadius, uOrigin;
uniform vec3 uSlope;
uniform float uPower, uAA, uEdge;
varying vec2 vP;
float archDistance() {
  float u = (vP.x - uOrigin.x) / uRadius.x;
  if (abs(u) >= 1.) return 1e4;
  float bend = 1. - sqrt(max(0., 1. - pow(abs(u), uPower)));
  float slope = uSlope.x + u*u * (uSlope.y + u*u * uSlope.z);
  // 实测上沿包含外侧暗边，实体面向下补偿约 1.2 个原尺寸像素。
  return uOrigin.y + uRadius.y * bend + u * slope + 1.2 * uEdge - vP.y;
}
float edgeWidth(float d) {
  // 斜率大的两翼要计入一个像素横跨的高度。限制弧端外侧哨兵值的影响。
  return mix(uAA, clamp(fwidth(d), uAA, 5. * uAA), uEdge);
}`;
const surface = /* glsl */ `
${arch}
${lightingFragment}
void main() {
  float d = archDistance();
  float coverage = clamp(.5 - d / edgeWidth(d), 0., 1.);
  float shadow = .22 * (1. - smoothstep(0., 8., d));
  float alpha = coverage + shadow * (1. - coverage);
  if (alpha < .002) discard;
  gl_FragColor = vec4(backgroundAt(vP) * coverage / alpha, alpha);
  #include <colorspace_fragment>
}`;
const mask = /* glsl */ `
${arch}
void main() {
  float d = archDistance();
  if (d < .5 * edgeWidth(d)) discard;
  gl_FragColor = vec4(0.);
}`;

export function backdrop(ctx: SetupContext, fit: number, tint: string) {
  const { THREE, stage, scene } = ctx;
  const light = lighting(ctx, fit, tint);
  const uniforms = {
    uStage: { value: new THREE.Vector2(stage.width, stage.height) },
    uAA: { value: 1080 / (stage.height * stage.pixelScale) },
    uRadius: { value: new THREE.Vector2() }, uOrigin: { value: new THREE.Vector2() },
    uSlope: { value: new THREE.Vector3() }, uPower: { value: 2 }, uEdge: { value: 0 },
  };
  const plane = new THREE.PlaneGeometry(stage.width, stage.height);
  const sheetMaterial = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...light.uniforms }, vertexShader: vertex, fragmentShader: surface,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const sheet = new THREE.Mesh(plane, sheetMaterial);
  sheet.position.z = -2000;
  sheet.renderOrder = -200;
  const clipMaterial = new THREE.ShaderMaterial({
    uniforms, vertexShader: vertex, fragmentShader: mask, colorWrite: false, depthWrite: true,
  });
  const clip = new THREE.Mesh(plane, clipMaterial);
  clip.position.z = 1500;
  clip.renderOrder = -100;
  scene.add(sheet, clip);
  return {
    update(f: number, visible: boolean, fx: number, fy: number, sx: number, corners: number, itemScale: number) {
      const a = archAt(f);
      sheet.visible = clip.visible = visible;
      uniforms.uRadius.value.set(a.a, a.b);
      uniforms.uOrigin.value.set(a.center, a.apex);
      uniforms.uSlope.value.set(a.tilt, a.cubic, a.quintic);
      uniforms.uPower.value = a.power;
      // 铺满时连同标准快门的首末子帧一起留足上角余量。
      uniforms.uEdge.value = Math.min(1, Math.max(0, 62.75 - f, f - 335.25) / .75);
      light.update(f, fx, fy, sx, corners, itemScale);
    },
    dispose() {
      plane.dispose();
      sheetMaterial.dispose();
      clipMaterial.dispose();
      light.dispose();
    },
  };
}
