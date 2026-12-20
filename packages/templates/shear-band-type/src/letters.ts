import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import { lineWidth } from './layout';

// 从公开字形取墨迹。用户导入的矢量字和内置点阵字都裁到真实笔画。
export function crop(bitmap: TextBitmap, segment = '', heavy = true) {
  const { width, height, data } = bitmap;
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[y * width + x]) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const w = Math.max(0, right - left);
  const h = Math.max(0, bottom - top);
  // 原版半格粗体已经包含横向加粗。斜笔保留原缺口，横竖笔仅在有余量的方向加厚。
  const ink = new Uint8Array(w * h);
  const source = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && !!data[(top + y) * width + x + left];
  const diagonal = /^[XYWM]$/.test(segment);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (source(x, y)) { ink[i] = 1; continue; }
      if (!heavy || diagonal) continue;
      const leftInk = source(x - 1, y), rightInk = source(x + 1, y);
      const above = source(x, y - 1), below = source(x, y + 1);
      // 一格以内的夹缝禁止两侧同时扩张，R 上腔和 E 两层横笔间都必须看得见黑色侧壁。
      const narrowX = (leftInk && (rightInk || source(x + 2, y))) || (rightInk && source(x - 2, y));
      const narrowY = (above && (below || source(x, y + 2))) || (below && source(x, y - 2));
      if (narrowX || narrowY) continue;
      const horizontal = (leftInk || rightInk) && (segment !== 'T' || x < w / 2);
      const vertical = (above || below) && (segment !== 'R' || y < 3 || y > h / 2);
      if (horizontal || vertical) ink[i] = 1;
    }
  }
  const filled = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x] === 1;
  return { w, h, filled };
}

// 正面网格与外轮廓侧壁共用顶点位置。字面弹入时，后沿到基线的距离保持不变。
function meshData(glyph: ReturnType<typeof crop>) {
  const { w, h, filled } = glyph;
  const vertices: number[] = [];
  const faces: number[] = [];
  const rims: number[] = [];
  type Point = [number, number, number];
  function quad(a: Point, b: Point, c: Point, d: Point, light: number, side: number) {
    const first = vertices.length / 3;
    vertices.push(...a, ...b, ...c, ...d);
    rims.push(light, side, light, side, 0, side, 0, side);
    faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      const x0 = x / w - .5, x1 = (x + 1) / w - .5;
      const y0 = 1 - y / h, y1 = 1 - (y + 1) / h;
      const a: Point = [x0, y0, 0], b: Point = [x1, y0, 0];
      const c: Point = [x1, y1, 0], d: Point = [x0, y1, 0];
      const back = (p: Point): Point => [p[0], p[1], -1];
      quad(a, b, c, d, filled(x, y - 1) ? 0 : 1, 0);
      if (!filled(x, y - 1)) quad(a, b, back(b), back(a), 0, 1);
      if (!filled(x, y + 1)) quad(c, d, back(d), back(c), 0, 1);
      if (!filled(x - 1, y)) quad(d, a, back(a), back(d), 0, 1);
      if (!filled(x + 1, y)) quad(b, c, back(c), back(b), 0, 1);
    }
  }
  return { vertices, faces, rims };
}

const vertexShader = /* glsl */ `
  attribute vec2 rim;
  uniform vec3 uSize;
  uniform float uCenter;
  varying vec3 vFace;

  void main() {
    vec3 p = position * uSize;
    p.x += uCenter;
    float spread = 0.00116 * (uSize.y - p.y) - 0.012 * position.z;
    p.x += (p.x + 4.0) * spread;
    p.y += p.z;
    vFace = vec3(position.y, rim);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uInk;
  uniform float uBands;
  varying vec3 vFace;

  void main() {
    float y = vFace.x;
    float highlight = smoothstep(0.84, 0.96, y);
    float shade = smoothstep(0.08, 0.74, y);
    float facing = 1.14 - 0.47 * shade + 0.42 * highlight;
    float relief = 0.014 * cos(6.2831853 * (y * uBands + 0.2)) + 0.049 * smoothstep(.22,.56,y) * (1. - smoothstep(.56,.8,y));
    vec3 color = uInk * vec3(1.0, facing + relief, 1.0);
    color += vec3(0.0, 0.052, 0.02) * vFace.y;
    if (vFace.z > 0.5) color = vec3(0.00015, 0.0001, 0.0004);
    gl_FragColor = vec4(color, 1.0);
  }
`;

export function buildLetters(ctx: SetupContext, text: string, font: FontStyle, ink: string, bands: number) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
  const input = Array.from(segments, ({ segment }) => {
    const bitmap = ctx.text.rasterize({ text: segment, size: 2, cells: 2, font: { ...font, shadow: false } });
    const glyph = crop(bitmap, segment, font.family === 'minecraft:default' && font.bold === true);
    const standard = glyph.h ? Math.min(50, Math.max(10, 44 * glyph.w / glyph.h)) : 18.5;
    let width = standard;
    if (/^[A-HJ-Z]$/.test(segment)) width = 31.5;
    if (/^[XYWM]$/.test(segment)) width = segment === 'Y' ? 39 : 40.5;
    if (/^[TE]$/.test(segment)) width = segment === 'T' ? 30 : 31;
    return { glyph, width };
  });
  const gap = 4.8;
  const span = Math.max(0, input.reduce((w, item) => w + item.width + gap, -gap));
  const fit = lineWidth(span, 322, 322) / Math.max(1, span);
  let x = -span / 2;
  const glyphs = input.flatMap(({ glyph, width }) => {
    const center = (x + width / 2) * fit - 4;
    x += width + gap;
    if (!glyph.h) return [];
    const data = meshData(glyph);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data.vertices), 3));
    geometry.setAttribute('rim', new THREE.BufferAttribute(new Float32Array(data.rims), 2));
    geometry.setIndex(data.faces);
    const size = new THREE.Vector3();
    const offset = { value: center };
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, side: THREE.DoubleSide,
      uniforms: {
        uSize: { value: size }, uCenter: offset,
        uInk: { value: new THREE.Color(ink) }, uBands: { value: bands },
      },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    return [{
      mesh, center, material,
      place(cx: number, scale: number, stretch: number) {
        offset.value = cx;
        size.set(width * fit * scale, 49 * fit * scale * stretch, 11.25 * fit / stretch);
      },
    }];
  });
  return {
    group, glyphs,
    dispose() {
      for (const { mesh, material } of glyphs) {
        mesh.geometry.dispose();
        material.dispose();
      }
    },
  };
}
