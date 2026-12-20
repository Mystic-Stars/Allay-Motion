import type { FontStyle, SetupContext } from '@allay/template-sdk';

// 各字共用墨迹边界，保留 1 的窄上半部。位图只在本次 setup 内由公开字体接口产生。
export function digitAtlas(ctx: SetupContext, font: FontStyle) {
  const { THREE } = ctx;
  const masks = Array.from('0123456789', (text) => ctx.text.rasterize({ text, size: 25, font, align: 'left' }));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = 0;
  let y1 = 0;
  for (const mask of masks) {
    mask.data.forEach((ink, i) => {
      if (!ink) return;
      const x = i % mask.width;
      const y = Math.floor(i / mask.width);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    });
  }
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const data = new Uint8Array(width * height * 40);
  masks.forEach((mask, digit) => {
    mask.data.forEach((ink, index) => {
      if (!ink) return;
      const col = digit * width + index % mask.width - x0;
      const row = y1 - 1 - Math.floor(index / mask.width);
      data[(row * width * 10 + col) * 4] = 255;
    });
  });
  const texture = new THREE.DataTexture(data, width * 10, height, THREE.RGBAFormat);
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return { width, height, texture };
}

// 先合成字面、底影与面板，再整体淡入淡出。四个槽的横向步长不随弹动缩放。
export const PANEL = `
  varying vec2 point;
  uniform sampler2D atlas;
  uniform vec2 halfSize, cells;
  uniform vec3 fill, border, face, shade;
  uniform float fade, strength, fillAlpha, drop, digitsX, places;
  uniform float digits[4], sizes[4], haloFade;
  uniform vec2 offsets[4];

  float ink(vec2 p, float digit) {
    if (min(p.x, p.y) < 0.0 || p.x >= cells.x || p.y >= cells.y) return 0.0;
    return texture2D(atlas, vec2((digit + p.x / cells.x) * 0.1, p.y / cells.y)).r;
  }
  vec4 numeral(vec2 p, float digit, float softness) {
    vec2 f = fract(p);
    float onFace = ink(p, digit);
    float onShade = ink(p + vec2(0.0, drop), digit);
    vec2 exposed = vec2(1.0 - ink(p + vec2(1.0, 0.0), digit), 1.0 - ink(p + vec2(0.0, 1.0), digit));
    vec2 bevel = smoothstep(vec2(0.28, 0.58), vec2(1.0), f) * exposed;
    float rim = 0.088 * (1.0 - smoothstep(0.0, 0.19, f.y)) * (1.0 - ink(p - vec2(0.0, 1.0), digit));
    vec3 lit = mix(face, vec3(1.0), max(rim, max(0.96 * bevel.x, 0.48 * bevel.y)));
    // 用边缘两侧的覆盖率柔化放大后的像素，连笔处没有亮缝。
    vec2 stepDir = sign(f - 0.5);
    vec2 aa = 0.5 * smoothstep(vec2(0.5 - softness), vec2(0.5), abs(f - 0.5));
    vec2 px = p + vec2(stepDir.x, 0.0);
    vec2 py = p + vec2(0.0, stepDir.y);
    float coverage = mix(mix(onFace, ink(px, digit), aa.x), ink(py, digit), aa.y);
    float sy = fract(p.y + drop) - 0.5;
    float feather = 0.5 * smoothstep(0.5 - softness, 0.5, abs(sy));
    float vertical = mix(onShade, ink(p + vec2(0.0, drop + sign(sy)), digit), feather);
    float under = mix(vertical, ink(p + vec2(stepDir.x, drop), digit), aa.x);
    float opacity = max(coverage, under);
    return vec4(mix(shade, lit, coverage / max(0.001, opacity)), opacity);
  }

  void main() {
    vec2 q = abs(point) - halfSize + 74.0;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 74.0;
    float aa = max(1.5, fwidth(d) * 0.67);
    float outer = smoothstep(-aa, aa, d);
    float edge = smoothstep(-aa, aa, d + 6.5);
    vec2 offset = max(abs(point) - max(halfSize - vec2(313.75, 145.25), 0.0), 0.0) / vec2(273.0, 220.5);
    float halo = min(1.0, strength * 1.405 * exp(-0.5 * dot(offset, offset)));
    // 边框内微弱的紫色反光集中在数字四周，左右留白仍透出背景。
    vec2 uv = point / halfSize;
    float light = exp(-dot(uv * uv, vec2(4.2, 1.8)));
    vec3 base = fill * (vec3(1.0, 0.79, 1.0) + vec3(0.35, 0.0, 0.29) * light);
    vec3 rgb = mix(base, border, edge);
    float a = mix(fillAlpha, 1.0, edge);
    float total = mix(a, halo * haloFade / max(fade, 0.0001), outer);
    rgb = mix(rgb, fill, outer);
    float pitch = (cells.x + 1.0) * 25.0;
    float x = (point.x - digitsX) / pitch + 0.5 * places;
    float pixel = max(0.07, fwidth(point.x) / 25.0);
    if (x >= 0.0 && x < places) {
      int slot = int(floor(x));
      float k = sizes[slot];
      if (k > 0.001) {
        vec2 origin = vec2((fract(x) - 0.5) * pitch, point.y) - offsets[slot];
        vec2 p = origin / (25.0 * k) + cells * 0.5;
        if (p.y > -drop - 0.5 && p.y < cells.y + 0.5) {
          vec4 glyph = numeral(p, digits[slot], min(0.48, 0.85 * pixel / k));
          float combined = glyph.a + (1.0 - glyph.a) * total;
          rgb = mix(rgb, glyph.rgb, glyph.a / max(combined, 0.0001));
          total = combined;
        }
      }
    }
    gl_FragColor = vec4(rgb, total * fade);
    #include <colorspace_fragment>
  }`;
