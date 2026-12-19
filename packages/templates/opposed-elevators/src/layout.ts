// C218，参考片 34。左件的中心纵坐标（640×360，向下）和顺时针转角。
// 三件的像素边界平移 10 帧后重合。出入画沿用完整尺寸，靠画幅裁掉画外部分。
import type { RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 37, outStart: 111, outEnd: 145 };
export const SIDE = 400 / 3;
export const SLOTS = [
  { id: 'minecraft:gold_ingot', x: 168, delay: 0, enter: 4 },
  { id: 'minecraft:diamond', x: 320, delay: 10, enter: 15 },
  { id: 'minecraft:iron_ingot', x: 1432 / 3, delay: 20, enter: 24 },
] as const;

const PATH: readonly (readonly [frame: number, y: number, tilt: number])[] = [
  [1, 480, -36], [3, 438, -34], [4, 418.8, -32], [5, 399.5, -30], [6, 379.1, -28],
  [7, 359.6, -26], [8, 341.6, -24], [9, 325.4, -22.6], [10, 311.22, -20.93],
  [12, 288.23, -18.51], [14, 270.08, -16.36], [16, 255.46, -14.66], [19, 238.05, -12.36],
  [22, 224.6, -10.45], [26, 210.94, -8.31], [30, 200.72, -6.5], [35, 191.61, -4.6],
  [40, 185.6, -2.99], [45, 181.95, -1.62], [49, 180.44, -0.64], [52, 180, 0],
  [55, 180.35, 0.67], [60, 181.58, 1.81], [66, 184.29, 3.27], [72, 188.64, 4.87],
  [78, 194.94, 6.66], [84, 203.78, 8.64], [90, 215.93, 10.9], [95, 229.49, 13.06], [96, 232.68, 13.53],
  [99, 243.64, 15.05], [102, 256.67, 16.73], [105, 272.72, 18.64], [108, 292.89, 20.88],
  [110, 309.49, 22.56], [112, 329.61, 24.38], [114, 354.11, 26.54], [115, 367.6, 27.8],
  [116, 381.9, 29], [117, 396.6, 30.3], [118, 410.4, 31.6], [119, 427.4, 33], [124, 510, 40],
];

// 不等距节点的三次 Hermite 插值。在极值处压平切线，避免顶点前后出现多余的反弹。
function slope(i: number, column: 1 | 2): number {
  const a = PATH[i - 1];
  const b = PATH[i]!;
  const c = PATH[i + 1];
  if (!a || !c) return 0;
  const left = b[0] - a[0];
  const right = c[0] - b[0];
  const before = (b[column] - a[column]) / left;
  const after = (c[column] - b[column]) / right;
  return before * after <= 0 ? 0 : (before * right + after * left) / (left + right);
}

export function flight(frame: number) {
  const i = PATH.findIndex(([f]) => f >= frame);
  if (i <= 0) return null;
  const a = PATH[i - 1]!;
  const b = PATH[i]!;
  const span = b[0] - a[0];
  const t = (frame - a[0]) / span;
  const sample = (column: 1 | 2) =>
    a[column] + (b[column] - a[column]) * t * t * (3 - 2 * t)
    + span * t * (1 - t) * ((1 - t) * slope(i - 1, column) - t * slope(i, column));
  return { y: sample(1), tilt: sample(2) };
}

export function layout(width: number, height: number, scale: number) {
  // 横向按外件的旋转包围框留边，纵向保持从屏幕下沿到中心的全行程。
  const unit = Math.min(height / 360, width / (340 + 170 * scale));
  return { unit, side: SIDE * unit * scale };
}
