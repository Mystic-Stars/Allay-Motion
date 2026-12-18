import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 15, outStart: 128, outEnd: 146 };
const FADE: Keys = [[0, 0], [1, 0.047], [2, 0.17], [5, 0.5], [10, 1], [128, 1], [144, 0.24], [145, 0.105], [146, 0]];
export const TICKS = [19, 23, 26, 29, 33, 36, 40, 43, 47, 50, 54, 57, 61, 64, 68, 71, 74, 78, 81, 85, 88];
export const opacityAt = (f: number): number => lerpKeys(FADE, f);

export function tickAt(f: number, start: number, end: number): number {
  // 三段时长的十进制表示在半整数附近有舍入误差，先还原到百万分之一帧。
  const frame = Math.round(f * 1e6) / 1e6;
  return countAt((frame - 15) / 72, start, end, (p) => p + 1e-10);
}
