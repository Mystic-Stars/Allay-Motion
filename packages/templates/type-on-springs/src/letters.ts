import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { DEPTH, HEIGHT, RIM } from './layout';

type Point = [number, number, number];
type Style = { text: string; font: FontStyle; top: string; bottom: string; side: string };

// 每个字素独立测墨迹。字面按整行基线渐变，小写字母不重复使用大写的顶部高光。
export function letters(ctx: SetupContext, style: Style) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(part: T) => { owned.push(part); return part; };
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(style.text);
  const glyphs = Array.from(segments, ({ segment: text }) => {
    const bmp = ctx.text.rasterize({ text, font: { ...style.font, shadow: false }, size: 2, cells: 2 });
    let l = bmp.width, r = -1, t = bmp.height, b = -1;
    for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
      if (!bmp.data[y * bmp.width + x]) continue;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
    return { bmp, l, t, w: r < 0 ? 9 : r - l + 1, h: b < 0 ? 0 : b - t + 1 };
  });
  const lines = Math.max(1, ...glyphs.map(g => g.h));
  const gap = .55;
  const cells = Math.max(1, glyphs.reduce((n, g) => n + g.w + gap, -gap));
  const dx = Math.min(335 / cells, HEIGHT * 1.24 / lines);
  const dy = HEIGHT / lines;
  const rimX = Math.min(RIM, dx * .46);
  const mat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  // 沿用 Three.js 的 sRGB 分段曲线和指数，保留插值前的浮点精度。
  const toSrgb = (v: number) => v < 0.0031308 ? v * 12.92 : 1.055 * v ** 0.41666 - 0.055;
  const displayColor = (hex: string) => {
    const c = new THREE.Color(hex);
    return c.setRGB(toSrgb(c.r), toSrgb(c.g), toSrgb(c.b));
  };
  const top = displayColor(style.top);
  const bottom = displayColor(style.bottom);
  const side = new THREE.Color(style.side);
  const trim = new THREE.Color(style.bottom).multiplyScalar(.95);
  const tint = (y: number) => {
    const t = Math.max(0, Math.min(1, .5 - y / HEIGHT));
    const c = top.clone().lerp(bottom, t);
    c.g *= 1 - .37 * t;
    c.b += .035 * Math.sin(Math.PI * t);
    return c.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace).multiplyScalar(1 + .22 * Math.exp(-t * 32));
  };
  const shades = Array.from({ length: lines + 1 }, (_, i) => tint(i * dy - HEIGHT / 2));
  let pen = -cells * dx / 2;
  const glyphObjects = glyphs.map(({ bmp, l, t, w, h }) => {
    const center = pen + w * dx / 2;
    pen += (w + gap) * dx;
    const object = new THREE.Group();
    group.add(object);
    const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!bmp.data[(y + t) * bmp.width + x + l];
    const points: number[] = [], colors: number[] = [], indices: number[] = [];
    function face(a: Point, b: Point, c: Point, d: Point, upper: typeof top, lower = upper, light = 1) {
      const i = points.length / 3;
      points.push(...a, ...b, ...c, ...d);
      for (const v of [upper, upper, lower, lower]) colors.push(v.r * light, v.g * light, v.b * light);
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    // 前表面的斜切和背面的向心收束分开，侧壁只出现在墨迹轮廓及字孔处。
    const point = (x: number, y: number, back: boolean, border = false): Point => [
      x * (back ? .95 : 1) - center * (.00054 * y + (back ? .035 : 0)),
      y - (back ? DEPTH : 0), (back ? -17 : 0) - (border ? .08 : 0),
    ];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!ink(x, y)) continue;
      const x0 = (x - w / 2) * dx, x1 = x0 + dx;
      const y0 = (h - y) * dy - HEIGHT / 2, y1 = y0 - dy;
      const a = point(x0, y0, false), b = point(x1, y0, false), c = point(x1, y1, false), d = point(x0, y1, false);
      const aa = point(x0, y0, true), bb = point(x1, y0, true), cc = point(x1, y1, true), dd = point(x0, y1, true);
      face(a, b, c, d, shades[h - y]!, shades[h - y - 1]!);
      face(aa, bb, cc, dd, side);
      if (!ink(x - 1, y)) face(a, d, dd, aa, side, side, 1.19);
      if (!ink(x + 1, y)) face(b, c, cc, bb, side, side, .8);
      if (!ink(x, y - 1)) face(a, b, bb, aa, side, side, 1.36);
      if (!ink(x, y + 1)) face(c, d, dd, cc, side);
      for (const back of [false, true]) {
        face(point(x0 - rimX, y0 + RIM, back, true), point(x1 + rimX, y0 + RIM, back, true),
          point(x1 + rimX, y1 - RIM, back, true), point(x0 - rimX, y1 - RIM, back, true), trim);
      }
    }
    if (points.length) {
      const geo = keep(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
      geo.setIndex(indices);
      object.add(new THREE.Mesh(geo, mat));

      // 用同一份文字墨迹投影。半字格上预滤一次，两端补透明边，变速和跳帧都无需重采样。
      const pad = 6, width = w + pad * 2, height = h + pad * 2 + 4;
      const mask = new Float32Array(width * height);
      const temp = new Float32Array(mask.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (ink(x, y)) for (let i = 0; i <= 4; i++) mask[(y + pad + i) * width + x + pad] = 1;
      }
      const weights = Array.from({ length: 11 }, (_, i) => Math.exp(-((i - 5) ** 2) / 10));
      const sum = weights.reduce((s, a) => s + a);
      const data = new Uint8Array(width * height * 4);
      for (let i = 0; i < mask.length; i++) {
        for (const [k, weight] of weights.entries()) temp[i] = temp[i]! + (mask[i + k - 5] ?? 0) * weight / sum;
      }
      for (let i = 0; i < temp.length; i++) {
        let alpha = 0;
        for (const [k, weight] of weights.entries()) alpha += (temp[i + (k - 5) * width] ?? 0) * weight / sum;
        data[4 * i + 3] = Math.round(144 * alpha);
      }
      const texture = keep(new THREE.DataTexture(data, width, height, THREE.RGBAFormat));
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      texture.flipY = true;
      texture.needsUpdate = true;
      const shadow = new THREE.Mesh(keep(new THREE.PlaneGeometry(width * dx, height * dy)),
        keep(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })));
      shadow.position.set(0, (h / 2 - 2) * dy - HEIGHT / 2, -18);
      object.add(shadow);
    }
    return { object, center };
  });
  return { group, glyphObjects, dispose() { for (const r of owned) r.dispose(); } };
}
