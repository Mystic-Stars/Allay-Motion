import type { SetupContext } from '@allay/template-sdk';
import { cloudTexture, starLightAt } from './clouds';
import { FRAME, STARS } from './layout';

// 底色按用户选定的 sRGB 主色调制。反光先叠在显示色上，再统一转回线性空间。
export const lightingFragment = /* glsl */ `
uniform sampler2D uCloud;
uniform vec3 uTint, uFrame, uBar, uRelic;
uniform vec2 uLayout;
float softSpot(vec2 d) { return exp(-dot(d, d)); }
vec3 backgroundAt(vec2 p) {
  vec2 uv = p / vec2(1920., 1080.) + .5;
  float value = texture2D(uCloud, uv).r * 85.;
  vec3 rgb = uTint * (value / 62.);
  // 暗角偏冷，亮云的蓝色较少。冷色预设保留自身的蓝调。
  rgb.b = max(0., rgb.b - min(uTint.b, 7.) * value / 62.) + max(0., 4.5 - .16 * value);
  vec2 local = p * uLayout;
  vec2 d = abs(local - uFrame.xy);
  float sides = softSpot(vec2(d.x - 79., max(0., d.y - 77.)) / vec2(29., 36.));
  float ends = softSpot(vec2(max(0., d.x - 62.), d.y - 89.) / vec2(41., 31.));
  rgb += 9. * uFrame.z * (.55 * sides + .78 * ends);
  vec2 q = local - uBar.xy;
  float bar = softSpot(vec2(max(0., abs(q.x) - 16.), q.y) / vec2(46., 28.));
  rgb += vec3(.79, 1., 1.12) * 35. * uBar.z * bar;
  float warm = softSpot((local - uRelic.xy) / vec2(74., 72.));
  rgb += vec3(20., 11.2, 6.8) * uRelic.z * warm;
  vec3 c = clamp(rgb / 255., 0., 1.);
  return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(vec3(.04045), c));
}`;

export function lighting(ctx: SetupContext, fit: number, color: string) {
  const { THREE, stage } = ctx;
  const tint = parseInt(color.slice(1), 16);
  const texture = cloudTexture(THREE);
  const frame = new THREE.Vector3(), bar = new THREE.Vector3(), relic = new THREE.Vector3();
  return {
    uniforms: {
      uCloud: { value: texture },
      uTint: { value: new THREE.Vector3(tint >> 16, (tint >> 8) & 255, tint & 255) },
      uLayout: { value: new THREE.Vector2(stage.width / (1920 * 3 * fit), stage.height / (1080 * 3 * fit)) },
      uFrame: { value: frame }, uBar: { value: bar }, uRelic: { value: relic },
    },
    update(f: number, fx: number, fy: number, sx: number, corners: number, itemScale: number) {
      const light = starLightAt(f);
      frame.set(fx / 3, fy / 3, Math.min(1, corners));
      bar.set(sx / 3 + light.shift, (fy + STARS.dy) / 3 + 2.5, light.power);
      relic.set((fx - FRAME.dx) / 3 + 22, (fy - FRAME.dy) / 3 - 47, Math.min(1, itemScale));
    },
    dispose() { texture.dispose(); },
  };
}
