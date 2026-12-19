import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import { lineWidth } from './layout';

// 自绘斜刷的笔心轨迹。每个点给出横坐标、纵坐标和落笔半径，字身高 80。
// 笔画按输入的字母组合，横画略向上挑，长竖画逐渐提笔。
type Point = readonly [x: number, y: number, radius: number];
type Stroke = readonly Point[];
const stem: Stroke = [[10, 0, 2], [9, 22, 6], [8, 61, 4], [7, 86, .6]];
const bar: Stroke = [[0, 10, 1], [14, 8, 7], [36, 4, 5], [52, 1, .5]];
const middle: Stroke = [[1, 45, 1], [17, 42, 6], [45, 37, 2]];
const foot: Stroke = [[5, 77, 1], [19, 74, 7], [42, 72, 5], [48, 71, 1]];
const loop: Stroke = [[6, 7, 1], [25, 4, 5], [41, 9, 7], [46, 18, 6], [42, 29, 6], [27, 38, 5], [4, 44, 1]];
const round: Stroke = [[47, 12, 1], [38, 5, 4], [25, 6, 6], [12, 16, 6], [6, 35, 5], [7, 55, 5],
  [14, 70, 6], [25, 76, 7], [38, 72, 5], [48, 62, 1]];
const arc: Stroke = [[32, 5, 2], [46, 14, 5], [51, 34, 6], [48, 57, 6], [36, 73, 3]];
const strokes: Record<string, Stroke[]> = {
  A: [[[5, 85, .5], [16, 37, 5], [29, 3, 4], [43, 36, 7], [56, 83, 1]], [[0, 57, 1], [16, 54, 7], [45, 50, 6], [63, 44, .5]]],
  B: [stem, loop, [[9, 42, 2], [32, 39, 5], [47, 50, 7], [45, 65, 6], [29, 75, 5], [4, 79, 1]]],
  C: [round],
  D: [stem, [[3, 1, 1], [20, 7, 5], [37, 20, 7], [46, 38, 7], [46, 51, 6], [39, 64, 6], [24, 74, 7], [5, 82, .8]]],
  E: [stem, bar, middle, foot],
  F: [stem, bar, middle],
  G: [round, [[21, 46, 1], [48, 40, 6], [46, 80, 2]]],
  H: [stem, middle, [[44, 2, 1], [43, 30, 6], [45, 82, 2]]],
  I: [stem],
  J: [[[39, 0, 2], [40, 33, 6], [39, 62, 5], [32, 74, 6], [17, 76, 6], [3, 60, 1]]],
  K: [stem, [[49, 0, 1], [27, 26, 6], [8, 43, 4], [27, 59, 7], [49, 82, 1]]],
  L: [stem, foot],
  M: [[[6, 85, 1], [8, 4, 5], [34, 50, 6], [60, 3, 4], [62, 48, 7], [65, 81, 1]]],
  N: [stem, [[8, 3, 3], [27, 40, 7], [45, 77, 4], [45, 38, 5], [44, 0, 1]]],
  O: [round, arc],
  P: [stem, loop],
  Q: [round, arc, [[26, 53, 1], [41, 72, 6], [56, 86, .5]]],
  R: [stem, loop, [[15, 41, 2], [36, 61, 7], [53, 82, .7]]],
  S: [[[55, -6, .5], [31, 3, 3], [12, 18, 6], [10, 28, 7], [28, 35, 5],
    [42, 45, 6], [47, 58, 7], [40, 70, 6], [26, 76, 6], [11, 75, 5], [0, 69, .8]]],
  T: [[[-6, 16, 1], [17, 10, 7], [40, 4, 5], [67, -6, .4]], [[32, 4, 2], [30, 23, 7], [27, 66, 4], [26, 101, .4]]],
  U: [[[8, 1, 1], [6, 32, 6], [7, 65, 5], [16, 75, 6], [31, 75, 6], [45, 64, 5], [46, 20, 6], [48, 0, 1]]],
  V: [[[1, 1, .6], [14, 39, 7], [27, 77, 4], [40, 34, 6], [54, -2, .5]]],
  W: [[[-4, 5, .7], [8, 32, 6], [26, 76, 6], [43, 28, 5], [61, 74, 6], [73, 33, 6], [89, -4, .7]]],
  X: [[[1, 2, 1], [26, 40, 7], [52, 81, 1]], [[51, 0, 1], [29, 35, 5], [3, 78, 2]]],
  Y: [[[0, 0, 1], [26, 42, 7], [53, -1, 1]], [[26, 40, 4], [27, 63, 6], [26, 84, 1]]],
  Z: [bar, [[48, 6, 3], [24, 42, 6], [5, 76, 3]], foot],
};

const advance: Record<string, number> = { ' ': 30, A: 62, E: 52, I: 22, M: 72, W: 84 };
const pad = 48;

// 红通道记录到笔锋的有向距离，绿通道存墨量供低分辨率层取光晕。
// 蓝通道和 alpha 分别记录笔毛的横向位置和此处的落笔半径。
function sweep(data: Uint8Array, stride: number, a: Point, b: Point) {
  const [x, y, r] = a;
  const dx = b[0] - x, dy = b[1] - y;
  const length = Math.hypot(dx, dy);
  const reach = Math.max(r, b[2]) + 4;
  const left = Math.floor(Math.min(x, b[0]) - reach), right = Math.ceil(Math.max(x, b[0]) + reach);
  const top = Math.floor(Math.min(y, b[1]) - reach), bottom = Math.ceil(Math.max(y, b[1]) + reach);
  for (let j = top; j < bottom; j++) {
    for (let i = left; i < right; i++) {
      const px = i + .5 - x, py = j + .5 - y;
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (length * length)));
      const radius = r + (b[2] - r) * t;
      const d = radius - Math.hypot(px - dx * t, py - dy * t);
      const offset = 4 * (j * stride + i);
      const ink = Math.min(255, Math.round(128 + 32 * d));
      if (ink <= data[offset]!) continue;
      data[offset] = ink;
      data[offset + 1] = Math.round(255 * Math.min(1, Math.max(0, d + .5)));
      data[offset + 2] = Math.round(128 + 10 * (px * dy - py * dx) / length);
      data[offset + 3] = Math.round(32 * radius);
    }
  }
}

function brushLine(text: string) {
  const chars = Array.from(text);
  const widths = chars.map(ch => advance[ch] ?? 56);
  const natural = widths.reduce((a, b) => a + b, 0);
  const width = lineWidth(natural);
  const fit = width / natural;
  const cols = width + 2 * pad, rows = 80 + 2 * pad;
  const data = new Uint8Array(cols * rows * 4);
  let x = pad;
  for (const [index, ch] of chars.entries()) {
    for (const stroke of strokes[ch] ?? []) {
      const points = stroke.map(([u, v, r]): Point =>
        [x + (u + .14 * (40 - v)) * fit, rows / 2 + (v - 40) * fit, r * fit]);
      for (let i = 1; i < points.length; i++) sweep(data, cols, points[i - 1]!, points[i]!);
    }
    x += widths[index]! * fit;
  }
  return { data, cols, rows, width, fit };
}

// 其他文字及用户选用的字体按整行真实墨迹排版，保留字内空洞、字间距和组合字。
function bitmapLine(bitmap: TextBitmap) {
  let left = bitmap.width, right = 0, top = bitmap.height, bottom = 0;
  for (let i = 0; i < bitmap.data.length; i++) {
    if (!bitmap.data[i]) continue;
    const x = i % bitmap.width, y = Math.floor(i / bitmap.width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  const w = right - left, h = bottom - top;
  if (w <= 0 || h <= 0) return null;
  const width = Math.ceil(lineWidth(w, 80, h));
  const fit = Math.min(1, width * h / (80 * w));
  const cols = width + 2 * pad, rows = 80 + 2 * pad;
  const data = new Uint8Array(cols * rows * 4);
  const height = Math.ceil(80 * fit);
  for (let y = 0; y < height; y++) {
    const row = top + Math.floor((y + .5) * h / height);
    for (let x = 0; x < width; x++) {
      const col = left + Math.floor((x + .5) * w / width);
      if (!bitmap.data[row * bitmap.width + col]) continue;
      const i = 4 * ((y + Math.floor((rows - height) / 2)) * cols + x + pad);
      data[i] = 255;
      data[i + 1] = 255;
    }
  }
  return { data, cols, rows, width, fit };
}

export function lettering(ctx: SetupContext, text: string, font: FontStyle) {
  if (!text) return null;
  const brush = font.family === 'embedded:default' && !font.bold && !font.italic && !font.underline
    && !font.strikethrough && !font.outline && /^[A-Z ]+$/.test(text);
  const map = brush ? brushLine(text) : bitmapLine(ctx.text.rasterize({ text, font, size: 2, cells: 2, bold: true }));
  if (!map) return null;
  const { THREE } = ctx;
  const texture = new THREE.DataTexture(map.data, map.cols, map.rows, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, width: map.width, fit: map.fit, brush };
}
