import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 60, outStart: 76, outEnd: 153 };
export const SIZE = 144;
export const BREAK = 76;
export const END = 146;
export const SHADOW = { shadow: 0.226, shadowRadius: 11.6, shadowX: 0, shadowY: 0 };

// 640×360，上鳃的红绿通道差跨过 40 的位置，补偿半帧曝光后换算到物品中心。
const RISE: Keys = [
  [1, 396], [3, 302], [4, 266], [5, 227.2], [6, 202.3], [7, 180.7],
  [8, 163], [9, 148.8], [10, 135.4], [11, 124.5], [12, 114.5], [13, 105.4],
  [14, 97.5], [16, 83.2], [18, 71.6], [20, 61.4], [22, 52.7], [24, 45.2],
  [26, 38.7], [28, 33], [30, 27.8], [32, 23.2], [34, 19.4], [36, 16],
  [38, 13], [40, 10.3], [42, 8], [44, 6.2], [46, 4.6], [48, 3.1],
  [50, 2], [52, 1.1], [54, 0.3], [55, 0], [59, 0],
];

// 读帧后的抖动按帧保持。76 帧的冲击点向右上跳，77 帧离开该位置。
const SHAKE: readonly (readonly [number, number])[] = [
  [-0.17, -0.33], [-0.1, 0], [-0.13, -0.1], [0, 0], [-0.15, -0.36],
  [0, 0], [-0.12, -0.21], [0.2, 0.6], [-0.25, -0.45], [0.15, -0.8],
  [0.55, -0.6], [-0.94, 1.1], [2, -1.3], [-0.12, -2.8], [0.35, 0.55],
  [-1.48, 2.8], [2.7, -3.1],
];

export function bucketPose(frame: number) {
  const n = Math.floor(frame + 0.5);
  const [x, y] = SHAKE[n - 60] ?? [0, lerpKeys(RISE, frame)];
  return { x, y, broken: n >= BREAK, visible: n >= 5 && n < END };
}

// 图标在三种画幅均按高度排版，竖屏预留两侧的碎片空间。
export function sceneUnit(width: number, height: number) {
  return Math.min(height / 360, width / 240);
}
