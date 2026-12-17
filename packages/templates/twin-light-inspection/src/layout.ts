import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 56, outStart: 250, outEnd: 282 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function captionAt(f: number, index: number, count: number) {
  const age = f - 31 - 15 * index / Math.max(1, count - 1);
  const spread = lerpKeys([[31, .42], [34, .5], [38, .67], [42, .84], [46, .98], [50, 1.04], [54, 1.04], [64, 1]], f);
  const y = lerpKeys([[0, 88], [1, 83], [3, 76], [5, 67], [8, 59], [10, 56], [13, 56], [20, 61], [28, 62]], age);
  const scale = lerpKeys([[0, 0], [1, .21], [3, .71], [6, 1], [9, 1.1], [14, 1.05], [20, 1]], age);
  return { y, scale, spread };
}
export function lamps(f: number, degrees: number, enabled: boolean, center = f) {
  const top = lerpKeys([[0, 346], [7, 174], [14, 31], [21, -17], [33, -158], [250, -158], [265, 3], [271, 96], [277, 318], [281, 365]], f);
  const turn = clamp((f - 124) / 32);
  const fall = lerpKeys([[8, 277], [22, 65], [31, -6], [42, 0]], f);
  return { top, index: center < 140 - 1e-8 ? 0 : 1, second: enabled ? turn : 0, first: enabled ? 1 - turn : 1,
    angle: (degrees - 30) * (turn - 0.5) * Math.PI / 90 + fall * 0.003, fall };
}
export const onPanel = (x: number, y: number) => Math.abs(x) <= 305 && Math.abs(y) <= 166;
