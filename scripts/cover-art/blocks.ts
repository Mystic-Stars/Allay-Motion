// 封面插画共用的颜色、像素缓冲和确定性随机数。
export type V = [number, number, number];
export type Color = number;
export const clamp = (v: number, hi = 1) => Math.max(0, Math.min(hi, v));
export const rgb = (c: Color): V => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];
export const shade = (c: Color, k: number) => (clamp((c >>> 16) * k, 255) << 16) | (clamp(((c >> 8) & 255) * k, 255) << 8) | (clamp((c & 255) * k, 255) | 0);
export function random(seed: number) {
  let n = seed;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

export interface Bitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function bitmap(width: number, height: number): Bitmap {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** 均匀分布的格点噪声。取样均做三次插值，放大也不会出现网格。 */
export function clouds(seed: number) {
  const r = random(seed);
  const field = Float32Array.from({ length: 65536 }, r);
  const at = (u: number, v: number) => field[((v & 255) << 8) + (u & 255)]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sample = (x: number, y: number) => {
    const u = Math.floor(x), v = Math.floor(y);
    const dx = smooth(x - u), dy = smooth(y - v);
    return (at(u, v) * (1 - dx) + at(u + 1, v) * dx) * (1 - dy)
      + (at(u, v + 1) * (1 - dx) + at(u + 1, v + 1) * dx) * dy;
  };
  return (x: number, y: number) => {
    let n = 0, weight = 0.55;
    for (let i = 0; i < 7; i++) {
      n += weight * sample(x, y);
      const u = 1.75 * x - 1.09 * y + 17;
      y = 1.09 * x + 1.75 * y;
      x = u;
      weight *= 0.46;
    }
    return n;
  };
}
