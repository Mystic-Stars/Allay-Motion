// 341，按 640 × 360 逐帧量出边框中心和两侧留白的透光率。
import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 39, outStart: 143, outEnd: 161 };
const FADE: Keys = [
  [0.5, 0], [1, 0.035], [2, 0.11], [3, 0.18], [4, 0.247], [5, 0.309], [7, 0.423],
  [9, 0.532], [10, 0.57], [12, 0.641], [15, 0.74], [17, 0.794], [20, 0.854],
  [21, 0.876], [25, 0.93], [28, 0.959], [30, 0.973], [32, 0.983], [35, 0.995],
  [39, 1], [143, 1], [144, 0.897], [145, 0.79], [146, 0.643], [147, 0.498], [148, 0.346], [149, 0],
];
const BELOW: Keys = [
  [1, 70.5], [2, 64.5], [3, 58.5], [4, 53.5], [5, 49], [6, 44.5], [8, 37],
  [9, 33.8], [10, 30.5], [11, 27.7], [12, 25.2], [15, 18.6], [17, 15], [19, 12],
  [21, 9.2], [25, 5.4], [28, 3.3], [30, 2.2], [32, 1.3], [35, 0.5], [39, 0],
];
const POP: Keys = [
  [0, 0], [1, 0.25], [2, 0.41], [3, 0.57], [4, 0.71], [5, 0.83], [6, 0.93],
  [7, 1.01], [9, 1.08], [11, 1.1], [13, 1.085], [16, 1.04], [19, 1.01], [22, 1],
];
export const revealAt = (f: number, index: number): number => lerpKeys(POP, f - 1 - 6 * index);
export const poseAt = (f: number) => ({ alpha: lerpKeys(FADE, f), y: -3 * lerpKeys(BELOW, f) });

// 进位帧直接换字。分段拉伸后只吸附读数，不影响上浮与弹动。
export function readingAt(f: number, from: number, to: number, ease: (p: number) => number): number {
  return countAt(f >= 86 ? 1 : (f + 0.75) / 87, from, to, ease);
}

export function panelLayout(digitsWidth: number, digitsHeight: number, prefixWidth: number) {
  const left = prefixWidth > 0 ? prefixWidth + 36 : 0;
  const width = left + digitsWidth;
  return { width: width + 202.5, height: digitsHeight + 115.5, prefixX: -width / 2, digitsX: left / 2 };
}

// 弹入围绕字格内偏右上方的支点，第二位较小时位移最明显。坐标使用 1080p 设计单位。
export function digitPoseAt(f: number, index: number) {
  const size = revealAt(f, index);
  return { size, x: (1 - size) * 12, y: (1 - size) * 36 + 0.9 };
}

// 外晕的消退滞后于框底，底板的淡出不受影响。
export const haloAt = (f: number) => lerpKeys([
  [0.5, 0], [2, 0.06], [5, 0.26], [12, 0.59], [17, 0.77], [25, 0.92], [39, 1],
  [85, 1], [86, 1.04], [143, 1.04], [144, 0.99], [145, 0.9], [146, 0.74],
  [147, 0.53], [148, 0.35], [149, 0],
], f);
