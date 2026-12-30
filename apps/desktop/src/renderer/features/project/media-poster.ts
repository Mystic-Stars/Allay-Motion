// 素材面板的静态模型对照。只读归一化后的几何和内嵌像素，不运行文件里的动画或脚本。
import { findBdfGlyph, rotateZyx, type BitmapFontTables, type ModelData } from '@allay/assets';

export interface MediaPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** 优先比较相同字形。只有图标的 BDF 也可以直接显示前几枚，不借用系统字体凑齐。 */
export function bitmapFontPoster(font: BitmapFontTables, sample: string): MediaPixels | undefined {
  const chosen = new Set<number>();
  const addGlyph = (i: number) => {
    if (i >= 0 && font.metrics[i * 5 + 1]! > 0 && font.metrics[i * 5 + 2]! > 0) chosen.add(i);
  };
  for (const c of sample) if (chosen.size < 8) addGlyph(findBdfGlyph(font.codepoints, c.codePointAt(0)!));
  for (let i = 0; i < font.codepoints.length && chosen.size < 8; i++) addGlyph(i);
  if (!chosen.size) return undefined;
  const edge = 4 + Math.max(...[...chosen].flatMap((i) => [font.metrics[i * 5 + 1]!, font.metrics[i * 5 + 2]!]));
  const width = Math.min(4, chosen.size) * edge, height = Math.ceil(chosen.size / 4) * edge;
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [index, i] of [...chosen].entries()) {
    const w = font.metrics[i * 5 + 1]!, h = font.metrics[i * 5 + 2]!;
    const left = (index % 4) * edge + Math.floor((edge - w) / 2);
    const top = Math.floor(index / 4) * edge + Math.floor((edge - h) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const byte = font.bits[font.offsets[i]! + y * Math.ceil(w / 8) + (x >> 3)]!;
      if (byte & (128 >> (x % 8))) data.set([139, 139, 139, 255], 4 * ((top + y) * width + left + x));
    }
  }
  return { width, height, data };
}
type Vec = [number, number, number];
type Uv = [number, number];
interface Transform { origin: Vec; axis: [Vec, Vec, Vec] }
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const rotate = ({ axis: [x, y, z] }: Transform, [a, b, c]: Vec): Vec => [
  x[0] * a + y[0] * b + z[0] * c,
  x[1] * a + y[1] * b + z[1] * c,
  x[2] * a + y[2] * b + z[2] * c,
];
const at = (tr: Transform, point: Vec) => add(tr.origin, rotate(tr, point));
const identity: Transform = { origin: [0, 0, 0], axis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
function transform(parent: Transform, origin: Vec, rotation: Vec, scale: Vec = [1, 1, 1]): Transform {
  const axis = (v: Vec) => rotate(parent, rotateZyx(v, rotation));
  return { origin: at(parent, origin), axis: [axis([scale[0], 0, 0]), axis([0, scale[1], 0]), axis([0, 0, scale[2]])] };
}

/** 同一个视角、按实际尺寸比例取景。深度缓冲避免背面盖住正面，半透明材质仅展示其像素。 */
export function modelPoster(data: ModelData, images: readonly MediaPixels[], side = 192): MediaPixels {
  const bones: Transform[] = [];
  const view = transform(transform(identity, [0, 0, 0], [16, 0, 0]), [0, 0, 0], [0, 148, 0]);
  for (const bone of data.bones) bones.push(transform(bones[bone.parent] ?? view, bone.origin, bone.rotation));
  const faces: { points: Vec[]; uv: Uv[]; texture: MediaPixels | undefined; light: number }[] = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const part of data.parts) {
    const matrix = transform(bones[part.bone] ?? view, part.origin, part.rotation, part.scale);
    for (const f of part.faces) {
      const points = f.points.map((p) => {
        const q = at(matrix, p);
        left = Math.min(q[0], left);
        top = Math.min(q[1], top);
        right = Math.max(q[0], right);
        bottom = Math.max(q[1], bottom);
        return q;
      });
      const n = rotate(matrix, f.normals[0]!);
      const light = 0.64 + 0.36 * Math.min(1, Math.abs(-0.35 * n[0] + 0.56 * n[1] + 0.75 * n[2]) / (Math.hypot(...n) || 1));
      faces.push({ points, uv: f.uv, texture: images[f.texture], light });
    }
  }
  const pixels = new Uint8ClampedArray(side * side * 4);
  const zBuffer = new Float64Array(side * side).fill(-Infinity);
  const scale = 0.9 * side / Math.max(right - left, bottom - top, 1e-6);
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2;
  // 对超密集且大量重叠的面限制总采样次数；超出时只展示元数据，不能给出残缺的对照图。
  let budget = 12_000_000;
  for (const { points, uv, texture, light } of faces) {
    for (const v of points) {
      v[0] = side / 2 + (v[0] - centerX) * scale;
      v[1] = side / 2 - (v[1] - centerY) * scale;
    }
    for (let j = 1; j + 1 < points.length; j++) {
      const a = points[0]!, b = points[j]!, c = points[j + 1]!;
      const u = uv[0]!, v = uv[j]!, w = uv[j + 1]!;
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-8) continue;
      const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
      const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
      const maxX = Math.min(side, Math.ceil(Math.max(a[0], b[0], c[0])));
      const maxY = Math.min(side, Math.ceil(Math.max(a[1], b[1], c[1])));
      budget -= (maxX - minX) * (maxY - minY);
      if (budget < 0) throw new Error('model preview limit');
      for (let y = minY; y < maxY; y++) for (let x = minX; x < maxX; x++) {
        const p = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / det;
        const q = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / det;
        const r = 1 - p - q;
        if (p < -1e-7 || q < -1e-7 || r < -1e-7) continue;
        const i = y * side + x;
        const depth = p * a[2] + q * b[2] + r * c[2];
        if (depth < zBuffer[i]!) continue;
        const texel = (axis: 0 | 1, edge: number) => Math.min(edge - 1, Math.max(0, Math.floor((u[axis] * p + v[axis] * q + w[axis] * r) * edge)));
        const src = texture ? 4 * (texel(1, texture.height) * texture.width + texel(0, texture.width)) : 0;
        const alpha = texture?.data[src + 3] ?? 255;
        if (!alpha) continue;
        zBuffer[i] = depth;
        for (let channel = 0; channel < 3; channel++) pixels[i * 4 + channel] = (texture?.data[src + channel] ?? 185) * light;
        pixels[i * 4 + 3] = alpha;
      }
    }
  }
  return { width: side, height: side, data: pixels };
}
