// 插画里的像素背景、氛围光和光点。位置都按 960×540（正方形特效 540×540）排，出图时再放大。
import { bitmap, clamp, random, rgb, type Color, type V } from './blocks';

export const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const packed = ([r, g, b]: V): number => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);

export class Light {
  readonly img;
  readonly rng;
  readonly scale;
  constructor(height: number, seed: number, square = false) {
    this.img = bitmap(square ? height : Math.round(16 * height / 9), height);
    this.rng = random(seed);
    this.scale = height / 540;
  }

  fill(draw: (x: number, y: number) => V) {
    const { width, height, data } = this.img;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const color = draw(x / this.scale, y / this.scale);
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }

  private region(x: number, y: number, w: number, h: number, color: Color, alpha: number, falloff?: (u: number, v: number) => number) {
    const { data, width, height } = this.img;
    const s = this.scale;
    const l = Math.max(0, Math.round(x * s)), r = Math.min(width, Math.round((x + w) * s));
    const t = Math.max(0, Math.round(y * s)), b = Math.min(height, Math.round((y + h) * s));
    const [red, green, blue] = rgb(color);
    for (let j = t; j < b; j++) for (let i = l; i < r; i++) {
      const index = (j * width + i) * 4;
      const a = falloff ? alpha * falloff(((i + 0.5) / s - x) / w, ((j + 0.5) / s - y) / h) : alpha;
      if (a <= 0) continue;
      const under = data[index + 3]! / 255;
      const out = a + under * (1 - a);
      const k = a / out;
      data[index] = data[index]! * (1 - k) + red * k;
      data[index + 1] = data[index + 1]! * (1 - k) + green * k;
      data[index + 2] = data[index + 2]! * (1 - k) + blue * k;
      data[index + 3] = 255 * out;
    }
  }

  rect(x: number, y: number, w: number, h: number, color: Color, opacity = 1) {
    this.region(x, y, w, h, color, opacity);
  }

  glow(x: number, y: number, rx: number, ry: number, color: Color, opacity: number) {
    this.region(x - rx, y - ry, 2 * rx, 2 * ry, color, opacity, (u, v) => {
      const f = clamp(1 - 4 * ((u - 0.5) ** 2 + (v - 0.5) ** 2));
      return f * f * f;
    });
  }

  spark(x: number, y: number, radius: number, color: Color, opacity: number) {
    const halo = Math.min(radius * 4, 256);
    this.glow(x, y, halo, halo, color, opacity * 0.34);
    this.region(x - radius, y - radius, 2 * radius, 2 * radius, color, opacity,
      (u, v) => Math.sqrt(Math.abs(u * 2 - 1)) + Math.sqrt(Math.abs(v * 2 - 1)) < 1 ? 1 : 0);
  }

  streak(x: number, y: number, toX: number, toY: number, weight: number, color: Color, opacity: number) {
    const dx = toX - x, dy = toY - y;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * this.scale));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const w = Math.max(1 / this.scale, weight * (1 - t * t));
      this.rect(x + dx * t - w / 2, y + dy * t - w / 2, Math.abs(dx) > Math.abs(dy) ? 1 / this.scale : w, Math.abs(dx) > Math.abs(dy) ? w : 1 / this.scale, color, opacity * (1 - t * t));
    }
  }

  // 边角压暗，保留天空、灯口和画面正中的亮度。
  vignette(level: number) {
    const { width, height, data } = this.img;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const d = ((i / width - 0.5) ** 2 + (j / height - 0.5) ** 2) * 2;
      const k = 1 - level * d * d;
      const p = (j * width + i) * 4;
      data[p] = data[p]! * k;
      data[p + 1] = data[p + 1]! * k;
      data[p + 2] = data[p + 2]! * k;
    }
  }
}

export function impact(size: number) {
  const p = new Light(size, 705, true);
  const r = p.rng;
  p.glow(270, 270, 260, 260, 0xff611e, 0.52);
  for (let i = 0; i < 80; i++) {
    const a = r() * 6.283, u = Math.cos(a), v = Math.sin(a), start = r() * 115, end = start + r() * 145;
    p.streak(270 + start * u, 270 + start * v, 270 + end * u, 270 + end * v, 1 + r() * 13, i % 3 === 0 ? 0xff8700 : 0xfff2b3, 0.85);
  }
  p.glow(270, 270, 134, 120, 0xffdf2e, 0.94);
  p.spark(270, 270, 180, 0xffffff, 1);
  return p.img;
}
