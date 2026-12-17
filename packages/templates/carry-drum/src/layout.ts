// C137，原片 341。按 60 fps 零基帧号量，位置以 1080 高的设计单位表示。
import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 39, outStart: 143, outEnd: 161 };
const FADE: Keys = [
  [1, 0], [2, 0.012], [3, 0.035], [4, 0.26], [5, 0.31], [7, 0.436], [10, 0.577], [15, 0.741],
  [20, 0.856], [25, 0.929], [30, 0.972], [39, 1], [143, 1], [145, 0.79], [148, 0.349], [149, 0],
];
const BELOW: Keys = [
  [1, 141], [4, 106], [5, 98], [8, 74], [10, 61], [12, 50], [15, 37], [18, 27],
  [20, 21], [23, 15], [25, 11], [30, 5], [35, 1], [39, 0],
];
const POP: Keys = [[0, 0], [1, 0.24], [2, 0.4], [3, 0.57], [4, 0.69], [5, 0.83], [7, 0.99], [9, 1.07], [11, 1.1], [14, 1.07], [18, 1.015], [21, 1]];
export const revealAt = (f: number, index: number): number => lerpKeys(POP, f - 1 - 6 * index);
export const poseAt = (f: number) => ({ alpha: lerpKeys(FADE, f), y: -1.5 * lerpKeys(BELOW, f) });

// 第 8–86 帧逐位读回，线性计数相位比整帧早 0.75 帧。到达帧后强制锁定大范围读数。
export function readingAt(f: number, from: number, to: number, ease: (p: number) => number): number {
  return countAt(f >= 86 ? 1 : (f + 0.75) / 87, from, to, ease);
}

export function panelLayout(digitsWidth: number, digitsHeight: number, prefixWidth: number) {
  const left = prefixWidth > 0 ? prefixWidth + 36 : 0;
  return { width: left + digitsWidth + 200, height: digitsHeight + 114, prefixX: -(left + digitsWidth) / 2, digitsX: left / 2 };
}
