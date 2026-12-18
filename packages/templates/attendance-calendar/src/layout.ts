import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 36, outStart: 174, outEnd: 188 };
export const STAMPS = [23, 27, 34, 40, 46, 53];
// 在 360 高的原片第 150 列跟踪各张纸的下沿，归并到前页之前依次收起。
const PAGES: Keys[] = [
  [[1, 66], [2, 94], [3, 164], [4, 208], [5, 236], [6, 253], [8, 268], [10, 272], [12, 274], [15, 274]],
  [[4, 66], [8, 201], [10, 231], [12, 248], [15, 263], [18, 270], [19, 271]],
  [[7, 66], [11, 197], [13, 222], [16, 246], [20, 262], [23, 268], [26, 271]],
  [[10, 66], [13, 176], [16, 211], [19, 234], [22, 249], [25, 259], [28, 265]],
  [[13, 66], [15, 155], [18, 187], [21, 211], [24, 229], [25, 234]],
  [[16, 66], [17, 100], [18, 118], [19, 138], [20, 158], [21, 175], [22, 191], [23, 205], [24, 218], [26, 238], [28, 253], [30, 263], [33, 273], [36, 277], [39, 278], [60, 272], [82, 278]],
];
export const FRONT = PAGES.length - 1;
const SCALE: Keys = [[174, 1], [176, 0.99], [178, 0.95], [179, 0.92], [180, 0.87], [181, 0.8], [182, 0.69], [183, 0.5], [184, 0.19], [185, 0.03], [186, 0]];
export function pageAt(f: number, i: number) {
  const keys = PAGES[i]!;
  const height = (lerpKeys(keys, f) - 66) / 212;
  const flare = lerpKeys([[16, 1.28], [21, 1.19], [24, 1.13], [30, 1.06], [36, 1.02], [45, 1], [60, 0.976], [82, 1]], f);
  return { height, flare, scale: lerpKeys(SCALE, f), visible: height > 0 && (i === FRONT || f <= keys[keys.length - 1]![0]) };
}
export function attendanceAt(f: number, before: number, after: number, day: number, daily: boolean) {
  const frame = Math.floor(f + 1e-6);
  const changed = daily && frame >= 87;
  // 第 168、169 帧为 50，第 170 帧已跳到 49，之后恢复每三帧减一。
  const n = Math.floor((frame - 18 + Number(frame >= 170)) / 3);
  const count = daily ? (changed ? after : before) : countAt(n / 55, before, after, (v) => v);
  return { count, date: day + Number(daily && frame >= 81), flip: daily ? lerpKeys([[75, 1], [81, 0], [87, 1]], f) : 1 };
}
