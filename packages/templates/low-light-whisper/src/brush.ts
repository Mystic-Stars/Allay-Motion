import type { FontStyle, SetupContext, TextBitmap } from '@allay/template-sdk';
import { LANES, lineWidth } from './layout';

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
  B: [stem, loop, [[9, 42, 2], [32, 39, 5], [47, 50, 7], [45, 65, 6], [29, 75, 5], [4, 79, 1]]],
  C: [round],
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
  U: [[[8, 1, 1], [6, 32, 6], [7, 65, 5], [16, 75, 6], [31, 75, 6], [45, 64, 5], [46, 20, 6], [48, 0, 1]]],
  V: [[[1, 1, .6], [14, 39, 7], [27, 77, 4], [40, 34, 6], [54, -2, .5]]],
  X: [[[1, 2, 1], [26, 40, 7], [52, 81, 1]], [[51, 0, 1], [29, 35, 5], [3, 78, 2]]],
  Y: [[[0, 0, 1], [26, 42, 7], [53, -1, 1]], [[26, 40, 4], [27, 63, 6], [26, 84, 1]]],
  Z: [bar, [[48, 6, 3], [24, 42, 6], [5, 76, 3]], foot],
};

// 六个斜刷字的落笔线，坐标相对各自的字格左上角。分叉笔用两道笔锋，
// 同一字母在任意文案和位置都复用这组笔画，笔画交界处取较厚的一笔。
const nibs: Record<string, Stroke[]> = {
  W: [
    [[3, 6, .6], [6, 20, 5.2], [13.4, 41, 5.8], [23.7, 73, 5.6], [23, 81, .9]],
    [[20, 26, .4], [23, 44, 1], [24, 64, 1.3], [25, 79, .6]],
    [[21, 80, 1], [28, 64, 5.8], [40, 39, 5.5], [46, 23, 2.1]],
    [[32, 78, .5], [40, 58, 1.8], [48, 39, 3], [47, 22, .5]],
    [[40, 26, .7], [46.8, 35, 7.5], [53, 48, 6.8], [60, 70, 5.6], [59, 84, .6]],
    [[57, 78, 1.4], [65, 57, 6.3], [75, 35, 7.4], [84, 18, 5.8], [97, -4, .7]],
    [[59, 73, 1.3], [73, 46, 2.7], [95, 3, 1.1]],
  ],
  A: [
    [[6, 82, .6], [16, 57, 3.6], [29.4, 19, 4], [36, 1, 1.1]],
    [[13, 84, .8], [25, 58, 3.5], [38, 17, 3.9], [41, -2, .7]],
    [[40, -2, .9], [42, 16, 6.2], [49, 36, 5.4], [55, 59, 3.3], [60, 78, .7]],
    [[37, 6, 1.1], [41, 29, 1.6], [54, 72, 1.5], [58, 83, .4]],
    [[40, 7, .6], [53, 42, 2.2], [64, 74, .4]],
    [[2, 53, 1.2], [17, 51, 6.7], [41, 49, 7.4], [55, 48, 6.5], [66, 42, .6]],
    [[4, 58, .6], [22, 55, 4.6], [44, 52, 3.6], [59, 53, .4]],
  ],
  S: [
    [[78, -8, .7], [66, -3, 2.2], [49.3, 7, 4.6], [32.6, 17, 6.1], [23.4, 26, 7.8], [13, 35, 1.5]],
    [[13, 33, 2.6], [29, 31, 5.8], [42, 35, 6.3], [49, 43, 7.6], [53, 52, 7.6],
      [52, 60, 7.2], [45, 69, 7.7], [34, 75, 7.1], [21, 76, 5.6], [0, 75, 1.1]],
    [[4, 65, .7], [18, 71, 3.1], [35, 74, 1.8], [49, 64, .8]],
    [[16, 30, 2.8], [34, 29, 2.7], [56, 35, .5]],
  ],
  T: [
    [[-3, 17, 1.2], [17, 12.5, 5.2], [44, 6.5, 6.8], [69, -2, 4], [95, -8, .6]],
    [[3, 22, .5], [20, 14, 2.2], [37, 11, 3.2], [79, -3, .4]],
    [[8, 24, 1], [17, 22.5, 1.4], [44, 14, 1.2]],
    [[40, 8, 5.5], [38, 29, 5.3], [32, 60, 3.8], [30, 80, 2.1], [24, 107, .4]],
    [[50, 3, .9], [47, 19, 3.6], [41.8, 48, 2.9], [36, 79, .6]],
  ],
  E: [
    [[2, 15, .8], [16, 10, 6.1], [37, 7, 6.7], [51, 6, 4.2], [65, 4, .4]],
    [[19, 4, 2.1], [19, 19, 3.6], [15.5, 42, 4], [11.8, 65, 2.5], [7, 75, .4]],
    [[14, 6, 1.6], [11, 25, 2.3], [6, 51, 1.7], [4, 84, .5]],
    [[-2, 44, 1.3], [17, 44, 7], [36, 41, 6.9], [53, 36, 1.4]],
    [[7, 70, 1], [18, 73, 7.8], [32, 73, 7.7], [43, 68, .7]],
    [[11, 79, .7], [25, 77, 3.5], [42, 76, .6]],
  ],
  D: [
    [[20, 4, 2.2], [16, 27, 2.9], [13, 52, 3.4], [5, 81, .9]],
    [[25, 7, .9], [19, 35, 2.1], [14, 62, 1.3], [9, 75, .5]],
    [[16, 9, 1.5], [25, 11, 6.9], [40.5, 21, 6.6], [48.5, 32, 5.3], [50, 43, 6.7],
      [48, 55, 6.9], [40, 66, 7.8], [30, 74, 8.1], [20, 79, 5.2], [8, 83, .8]],
    [[18, 1, .7], [33.5, 7, 2.6], [44.5, 15, 3.5], [49, 26, 1.1]],
    [[52, 49, .6], [41, 61, 3.1], [27, 70, 2.8], [7, 75, .6]],
  ],
};

const advance: Record<string, number> = { ' ': 30, A: 62, E: 52, I: 22, M: 72, W: 84 };
const pad = 68;
export const laneHeight = 80 + 2 * pad;

// 红通道记录到笔锋的有向距离，绿通道存墨量供投影和光晕使用。
// 蓝通道存柔光，alpha 记录笔压，细笔处更容易断墨。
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
      data[offset + 3] = Math.min(255, Math.round(32 * radius));
    }
  }
}

// 每个弹起相位占一条有独立留白的纹理行。长行有六组相位，内存与文案长度无关。
const bearings: Record<string, number> = { W: 8, A: 3, S: 11, T: 17, E: 4, D: 2 };

function brushLine(text: string) {
  const chars = Array.from(text);
  const widths = chars.map(ch => advance[ch] ?? 56);
  const natural = widths.reduce((a, b) => a + b, 0);
  const width = lineWidth(natural);
  const fit = width / natural;
  const cols = width + 2 * pad;
  const count = Math.min(LANES, chars.length);
  const rows = laneHeight * count;
  const data = new Uint8Array(cols * rows * 4);
  const centers: number[] = [];
  let x = pad;
  for (let lane = 0; lane < count; lane++) {
    const first = Math.floor(lane * chars.length / count);
    const end = Math.floor((lane + 1) * chars.length / count);
    const y = (lane + .5) * laneHeight;
    const start = x;
    for (let index = first; index < end; index++) {
      const ch = chars[index]!;
      const drawn = nibs[ch];
      for (const stroke of drawn ?? strokes[ch] ?? []) {
        const points = stroke.map(([u, v, r]): Point =>
          [x + (u + (drawn ? 0 : .14 * (40 - v))) * fit, y + (v - 40) * fit, r * fit]);
        for (let i = 1; i < points.length; i++) sweep(data, cols, points[i - 1]!, points[i]!);
      }
      x += widths[index]! * fit;
    }
    const offset = end === first + 1 ? bearings[chars[first]!] ?? 0 : 0;
    centers.push((start + x - cols) / 2 + offset * fit);
  }
  return { data, cols, rows, width, fit, centers };
}

// 三次滑动均值近似宽高斯。发光来自运行时本行的绿通道，蓝通道以两倍精度存放低亮区域。
// 各行分开滤波，邻字延迟出现时不串光。只在 setup 中执行。
function bloom(map: ReturnType<typeof brushLine>) {
  const { data, cols, centers, fit } = map;
  const radius = Math.max(1, Math.round(20 * fit));
  const span = 2 * radius + 1;
  const a = new Float32Array(cols * laneHeight);
  const b = new Float32Array(a.length);
  function blur(input: Float32Array, output: Float32Array, lines: number, length: number, step: number, jump: number) {
    for (let j = 0; j < lines; j++) {
      const start = j * jump;
      let total = 0;
      for (let i = 0; i < radius; i++) total += input[start + i * step]!;
      for (let i = 0; i < length; i++) {
        if (i + radius < length) total += input[start + (i + radius) * step]!;
        if (i > radius) total -= input[start + (i - radius - 1) * step]!;
        output[start + i * step] = total / span;
      }
    }
  }
  for (let lane = 0; lane < centers.length; lane++) {
    const start = lane * a.length * 4;
    for (let i = 0; i < a.length; i++) a[i] = data[start + i * 4 + 1]!;
    for (let pass = 0; pass < 3; pass++) {
      blur(a, b, laneHeight, cols, 1, cols);
      blur(b, a, cols, laneHeight, cols, 1);
    }
    for (let i = 0; i < a.length; i++) data[start + i * 4 + 2] = Math.min(255, Math.round(2 * a[i]!));
  }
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
  const cols = width + 2 * pad, rows = laneHeight;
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
  return { data, cols, rows, width, fit, centers: [0] };
}

export function lettering(ctx: SetupContext, text: string, font: FontStyle) {
  if (!text) return null;
  const brush = font.family === 'embedded:default' && !font.bold && !font.italic && !font.underline
    && !font.strikethrough && !font.outline && /^[A-Z ]+$/.test(text);
  const map = brush ? brushLine(text) : bitmapLine(ctx.text.rasterize({ text, font, size: 2, cells: 2, bold: true }));
  if (!map) return null;
  if (font.shadow !== false) bloom(map);
  const { THREE } = ctx;
  const texture = new THREE.DataTexture(map.data, map.cols, map.rows, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, width: map.width, fit: map.fit, centers: map.centers, brush };
}
