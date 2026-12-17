import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 52, outStart: 194, outEnd: 213 };
const WIDTH: Keys = [[0, 275], [12, 300], [20, 318], [32, 344], [40, 358], [52, 376], [60, 386], [80, 405], [100, 419], [120, 428], [140, 435], [160, 439], [180, 443]];
const OPACITY: Keys = [[5, 0], [8, 0.07], [12, 0.23], [16, 0.45], [20, 0.61], [28, 0.79], [40, 0.92], [52, 0.98], [65, 1], [194, 1], [198, 0.96], [202, 0.88], [204, 0.81], [206, 0.66], [208, 0.46], [210, 0.09], [211, 0]];
export const matAt = (f: number) => ({ scale: lerpKeys(WIDTH, f) / 443, alpha: lerpKeys(OPACITY, f) });
export function matBox(w: number, h: number, padding: number, radius: number, outline = 0) {
  const inset = padding + outline;
  return { width: w + 2 * inset, height: h + 2 * inset, radius: Math.min(radius, inset + Math.min(w, h) / 2) };
}
