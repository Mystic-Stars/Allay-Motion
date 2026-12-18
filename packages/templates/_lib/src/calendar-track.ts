// 196 与 149 分别测过，十次物品变色的首帧相同。最后一格还有两帧放大。
import { lerpKeys, type Keys, type RefSegments } from './ref-track';

export const DAYS = [43, 47, 51, 55, 59, 63, 68, 73, 79, 85] as const;
export const calendarSegments = (bold: boolean): RefSegments => ({ inStart: 0, inEnd: 43, outStart: 128, outEnd: bold ? 178 : 173 });

// 以装订轴为原点，量下沿到轴的距离（640×360 取样）。各层的起落间隔不相等。
const LOWER: Keys = [
  [0, 0], [1, 3], [3, 7], [5, 12], [7, 17], [10, 31], [12, 44], [15, 73], [17, 100],
  [19, 134], [20, 155], [21, 176], [22, 191], [23, 195], [24, 198], [25, 192], [28, 177],
  [31, 172], [34, 171], [38, 175], [41, 181], [44, 188], [48, 194], [52, 196], [56, 198],
];
const FLARE: Keys = [[0, 1.23], [10, 1.25], [15, 1.23], [18, 1.2], [20, 1.13], [22, 1.02], [23, 1], [30, 0.95], [34, 0.93], [42, 0.97], [52, 1]];
const EXIT: Keys = [
  [128, 1], [132, 0.99], [136, 0.973], [140, 0.945], [144, 0.905], [148, 0.846], [150, 0.81], [152, 0.766],
  [154, 0.71], [156, 0.646], [158, 0.562], [159, 0.51], [160, 0.445], [161, 0.362], [162, 0.24], [163, 0],
];
export const calendarScale = (f: number): number => lerpKeys(EXIT, f);

// 沿每页的暗边追踪到被下一页遮住为止。数值是下沿在原片缩图上的纵坐标。
const EDGES: readonly Keys[] = [
  [[0, 83], [1, 86], [5, 94], [10, 114], [13, 135], [17, 182], [19, 217], [21, 260], [22, 279], [23, 283]],
  [[1, 83], [7, 97], [10, 109], [13, 128], [17, 169], [19, 199], [21, 239], [22, 261], [24, 283]],
  [[2, 83], [7, 92], [10, 100], [13, 114], [17, 145], [19, 168], [22, 218], [24, 261], [25, 278], [26, 283]],
  [[3, 83], [10, 94], [13, 105], [17, 128], [19, 145], [22, 183], [24, 219], [26, 261], [28, 283]],
  [[6, 83], [10, 87], [13, 97], [17, 114], [19, 127], [22, 156], [24, 183], [26, 217], [28, 261], [30, 283], [32, 271], [34, 263], [36, 262]],
  [[10, 83], [13, 87], [17, 92], [19, 97], [22, 109], [24, 121], [26, 136], [28, 156], [30, 183], [32, 219], [34, 261], [36, 283], [38, 272], [40, 263], [42, 260]],
];
export const FRONT = EDGES.length;
const HIDDEN = [24, 26, 28, 30, 36, 42];
export function pagePose(f: number, index: number) {
  const edge = EDGES[index];
  const height = edge ? lerpKeys(edge, f) - 83 : lerpKeys(LOWER, f - 20);
  const visible = height > 0 && f < (HIDDEN[index] ?? Infinity);
  const bottom = edge ? lerpKeys([[0, 1.25], [80, 1.23], [150, 1.13], [198, 1]], height) : lerpKeys(FLARE, f - 20);
  return { visible, height: 3 * height, bottom };
}

export function dayCell(index: number) {
  return { x: (index % 5 - 2) * 173, y: Math.floor(index / 5) * 171 + 275 };
}

export function stampScale(f: number, index: number, limit: number): number {
  if (index >= limit || f < DAYS[index]! - 0.5) return 0;
  return index === 9 ? lerpKeys([[84.5, 0], [85, 0.72], [86, 0.93], [87, 1]], f) : 1;
}
