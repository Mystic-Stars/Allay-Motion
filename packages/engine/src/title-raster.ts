// 可编辑的平面立体字。只消费字体栅格的覆盖率，矢量、游戏位图与内嵌点阵字共用同一套光照、描边和挤出。
import type { TitleStyle } from '@allay/template-sdk';
import { distanceToInk, type Rgba } from './stroke-text';

type Rgb = readonly [number, number, number];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const channel = (hex: string, start: number) => Number.parseInt(hex.slice(start, start + 2), 16);
const rgb = (hex: string): Rgb => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

/** 最坏情况也把两张距离场和颜色缓冲限制在预算内，包括四周留出的空间。 */
export function titleResolution(width: number, height: number, k: number, style: TitleStyle, outline: number): number {
  const extra = 2 * (style.weight + style.depth + outline + 1.5);
  const w = width + extra, h = height + extra;
  return Math.min(k, 4080 / Math.max(w, h), Math.sqrt(4_000_000 / (w * h)));
}

// 方形笔触用棋盘距离，保留像素字体的直角和阶梯。两遍动态规划，无关描边宽度。
function squareDistance(ink: Uint8Array, w: number, h: number) {
  const out = new Uint16Array(w * h);
  out.fill(16384);
  for (const d of [1, -1]) {
    for (let y = d === 1 ? 0 : h - 1; y >= 0 && y < h; y += d) {
      for (let x = d === 1 ? 0 : w - 1; x >= 0 && x < w; x += d) {
        const i = y * w + x;
        if (ink[i]) { out[i] = 0; continue; }
        let v = out[i]!;
        if (x - d >= 0 && x - d < w) v = Math.min(v, out[i - d]! + 1);
        if (y - d >= 0 && y - d < h) {
          const prev = i - d * w;
          v = Math.min(v, out[prev]! + 1, x > 0 ? out[prev - 1]! + 1 : v, x < w - 1 ? out[prev + 1]! + 1 : v);
        }
        out[i] = v;
      }
    }
  }
  return out;
}

/** 均值滤波，越界采样为透明。两个方向各两遍得到三角核；开销和半径无关。 */
function smooth(src: Uint8Array, dst: Uint8Array, w: number, h: number, radius: number, vertical: boolean) {
  const step = vertical ? w : 1;
  const span = vertical ? h : w;
  const lines = vertical ? w : h;
  const divisor = 2 * radius + 1;
  for (let line = 0; line < lines; line++) {
    let i = vertical ? line : line * w;
    let sum = 0;
    for (let d = 0; d < Math.min(span, radius); d++) sum += src[i + d * step]!;
    for (let d = 0; d < span; d++, i += step) {
      if (d + radius < span) sum += src[i + radius * step]!;
      if (d > radius) sum -= src[i - (radius + 1) * step]!;
      dst[i] = Math.round(sum / divisor);
    }
  }
}

/** 投影取最终外轮廓（含挤出），复用距离场的两个工作区。叠黑影后仍存直通 alpha。 */
function dropShadow(img: Rgba, k: number, shade: number, a: Uint8Array, b: Uint8Array) {
  const { W, H, data } = img;
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3]!;
  const radius = Math.max(1, Math.round(k * 0.31));
  for (const vertical of [false, true]) {
    smooth(a, b, W, H, radius, vertical);
    smooth(b, a, W, H, radius, vertical);
  }
  const offset = Math.round(k * 0.42) * W;
  for (let i = offset; i < a.length; i++) {
    const p = i * 4, face = data[p + 3]!;
    if (face === 255) continue;
    const total = Math.round(face + a[i - offset]! * shade * (1 - face / 255));
    if (total === face) continue;
    for (let c = 0; c < 3; c++) data[p + c] = Math.round(data[p + c]! * face / total);
    data[p + 3] = total;
  }
}

/** 按实际墨迹裁边、居中，首尾空格不把标题推离中心。 */
export function titleRgba(fill: Rgba, k: number, top: Rgb, outline: Rgb, border: number, style: TitleStyle): Rgba {
  let x0 = fill.W, y0 = fill.H, x1 = -1, y1 = -1;
  for (let y = 0; y < fill.H; y++) for (let x = 0; x < fill.W; x++) {
    if (!fill.data[(y * fill.W + x) * 4 + 3]) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return { W: 1, H: 1, data: new Uint8Array(4) };
  const depth = style.depth * k;
  const bold = style.weight * k;
  const bevel = style.bevel * k;
  const radius = border * k;
  const shadow = style.shade > 0 ? k * 0.66 : 0;
  const edge = Math.ceil(radius + bold + shadow) + 2;
  const W = x1 - x0 + 1 + 2 * edge, H = y1 - y0 + 1 + 2 * edge + Math.ceil(depth + shadow);
  const mask = new Uint8Array(W * H);
  const alpha = new Uint8Array(W * H);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const index = (y - y0 + edge) * W + x - x0 + edge;
    alpha[index] = fill.data[(y * fill.W + x) * 4 + 3]!;
    mask[index] = alpha[index]! >= 128 ? 1 : 0;
  }
  const transform = style.square ? squareDistance : distanceToInk;
  const outside = transform(mask, W, H);
  for (let i = 0; i < mask.length; i++) mask[i] = 1 - mask[i]!;
  const inside = transform(mask, W, H);
  // 正值表示点在字面以内。抗锯齿边缘沿用字体给出的部分覆盖率。
  const distance = (i: number) => {
    const a = alpha[i]!;
    return bold + (a === 255 ? inside[i]! - 0.5 : a === 0 ? 0.5 - outside[i]! : a / 255 - 0.5);
  };

  const bottom = rgb(style.bottom), wall = rgb(style.side);
  const data = new Uint8Array(W * H * 4);
  const slope = Math.max(1, Math.round(bevel * 0.7));
  // 同一列只需记住刚经过的墨迹和外框边缘。挤出再深也只扫一遍。
  const last = new Float32Array(W).fill(-Infinity);
  const lastBorder = new Float32Array(W).fill(-Infinity);
  const sideLight = new Float32Array(W);
  for (let y = 0; y < H; y++) {
    const v = clamp((y - edge) / Math.max(1, y1 - y0));
    const gloss = style.gloss * (v < 0.45 ? 0.16 * (1 - v) : -0.1 * (1 - v));
    const grad = clamp(v + (v < 0.45 ? -0.05 : 0.04) * style.gloss);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const sd = distance(i);
      const ink = clamp(0.5 + sd);
      const rim = clamp(0.5 + sd + radius);
      const solid = Math.max(ink, clamp(last[x]! + depth - y));
      const outer = Math.max(rim, clamp(lastBorder[x]! + depth - y));
      if (!outer) continue;
      let shine = 0;
      if (ink) {
        const sx = Math.min(slope, x, W - 1 - x);
        const sy = Math.min(slope, y, H - 1 - y);
        const dx = sx ? (distance(i + sx) - distance(i - sx)) / (2 * sx) : 0;
        const dy = sy ? (distance(i + sy * W) - distance(i - sy * W)) / (2 * sy) : 0;
        const normal = dx * 0.44 + dy * 0.9;
        shine = bevel > 0 ? clamp(bevel - sd + 0.4) * Math.min(1, Math.max(-1, normal)) : 0;
        sideLight[x] = 0.97 + dx * 0.3;
        last[x] = y + ink;
      }
      if (rim) lastBorder[x] = y + rim;
      const lateral = sideLight[x]! * (1 - clamp((y - last[x]!) / Math.max(1, depth)) * 0.32);
      for (let c = 0; c < 3; c++) {
        const base = top[c]! + (bottom[c]! - top[c]!) * grad;
        const light = shine * 0.56 + gloss;
        const front = Math.min(255, Math.max(0, base + (light > 0 ? 255 - 0.76 * base : base) * light));
        const body = wall[c]! * lateral;
        data[i * 4 + c] = Math.round(Math.min(255, (front * ink + body * (solid - ink) + outline[c]! * (outer - solid)) / outer));
      }
      data[i * 4 + 3] = Math.round(255 * outer);
    }
  }
  const image = { data, W, H };
  if (shadow) dropShadow(image, k, style.shade, alpha, mask);
  return image;
}
