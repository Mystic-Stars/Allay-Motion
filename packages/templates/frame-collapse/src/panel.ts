// 两张程序化 UI 面板。原版裂纹只落在盖板的内平面。
import type { SetupContext } from '@allay/template-sdk';
import { SLOT, coverTone, slotTone } from './layout';

export function frameTexture(ctx: SetupContext, cover: boolean) {
  const { THREE } = ctx;
  const width = cover ? 30 : 648;
  const height = cover ? 30 : 660;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gray = cover ? coverTone(x, y) : slotTone((x + 0.5) * SLOT.width / width, (y + 0.5) * SLOT.height / height);
      if (gray < 0) continue;
      const k = 4 * ((height - y - 1) * width + x);
      data[k] = data[k + 1] = data[k + 2] = gray;
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// 仅对格框的缩放做径向采样，快速弹出、缩没时边缘宽，停住后恢复像素边。
// 盖板裂纹中浅灰的那一级在片中反而更深，核对第 24 和 73 帧。
export const PANEL_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D crack;
uniform float showCrack;
uniform float smear;
uniform float fragmentAge;
varying vec2 vUv;

vec4 surface(vec2 xy) {
  if (max(abs(xy.x), abs(xy.y)) >= 0.5) return vec4(0.0);
  vec4 paint = texture2D(map, xy + 0.5);
  vec2 local = xy * (30.0 / 26.0);
  if (fragmentAge >= 0.0) {
    // 破裂后的头几帧里，留在格内的方片逐列露出中央空隙。
    vec2 tile = floor(16.0 * (local + 0.5)) - 7.5;
    float radius = max(abs(tile.x), abs(tile.y));
    if (radius > 7.5 || radius < 1.3 + fragmentAge * 0.72) return vec4(0.0);
    float life = 1.8 + mod(5.0 * tile.x + 3.0 * tile.y, 7.0);
    if (fragmentAge > life) return vec4(0.0);
    paint = vec4(vec3(0.5583), 1.0);
  }
  if (showCrack > 0.5 && max(abs(local.x), abs(local.y)) < 0.5) {
    vec4 k = texture2D(crack, local + 0.5);
    if (k.a > 0.1) {
      float ink = mix(0.04817, 0.0185, smoothstep(0.08, 0.27, k.r));
      paint.rgb = mix(paint.rgb, vec3(ink), k.a);
    }
  }
  return vec4(paint.rgb * paint.a, paint.a);
}

void main() {
  vec2 xy = (vUv - 0.5) * 1.6;
  vec4 colour = vec4(0.0);
  if (smear > 0.009) {
    for (int j = 0; j < 13; j++) {
      float scale = 1.0 + smear * (float(j) - 6.0) / 13.0;
      colour += surface(xy / scale);
    }
    colour /= 13.0;
  } else {
    colour = surface(xy);
  }
  if (colour.a <= 0.0) discard;
  gl_FragColor = vec4(colour.rgb / colour.a, colour.a);
}
`;

export const SHINE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float center;
varying vec2 vUv;
void main() {
  vec4 panel = texture2D(map, vUv);
  if (panel.a < 0.5) discard;
  float d = (vUv.x + 1.0 - vUv.y) * 0.5;
  float r = (d - center) / 0.093;
  float glow = exp(-0.5 * r * r);
  // 黑色轮廓拾取很少的白光，槽内和浅灰斜面更亮。
  float alpha = mix(0.075, 0.49, smoothstep(0.0, 0.5, panel.r));
  gl_FragColor = vec4(vec3(1.0), alpha * glow);
}
`;
