// C107，参考片 111。以方孔为锚，坐标和直径用 640 × 360 像素。
import type { SetupContext } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 36, outStart: 176, outEnd: 224 };

export function windows(fps: number, params: SetupContext['params']) {
  return overlayWindows(fps, num(params.inDuration, 36 / 60), num(params.hold, 140 / 60), num(params.outDuration, 49 / 60));
}

export const TOKENS = [
  { x: 249.5, y: 177.37, start: 0, end: 0, color: '#e45266' },
  { x: 320.44, y: 169.4, start: 5, end: 4, color: '#ffc408' },
  { x: 384.88, y: 176.62, start: 14, end: 12, color: '#8057ff' },
] as const;

const RISE: Keys = [
  // 第 1、6、15 帧在曝光后半段已有极小轮廓，整帧中心从下一帧起清楚可见。
  [1 + 1e-6, 0], [1.25, 0.016], [2, 0.045], [3, 0.121], [4, 0.306], [5, 0.727], [6, 0.948],
  [7, 1.035], [8, 1.079], [9, 1.097], [10, 1.1], [12, 1.098], [14, 1.091],
  [15, 1.085], [16, 1.071], [17, 1.049], [18, 1.027], [19, 1.015], [22, 1],
];
const FALL: Keys = [
  [173, 1], [176, 1.005], [178, 1.02], [179, 1.036], [180, 1.063],
  [181, 1.079], [182, 1.089], [184, 1.096], [187, 1.1], [188, 1.093],
  [189, 1.064], [190, 0.998], [191, 0.858], [192, 0.497], [193, 0.195],
  [194, 0.082], [195, 0.024], [195.5, 0],
];

// 最大错拍时压缩退出间隔，让最后一枚在快门余量前收完。
function exitRate(stagger: number) {
  return Math.min(7 / 3, stagger / (5 / 60));
}

export function tokenPose(slot: number, frame: number, stagger: number, spacing: number) {
  const token = TOKENS[slot]!;
  const rate = stagger / (5 / 60);
  const phase = frame - token.start * rate;
  const exit = frame - token.end * exitRate(stagger);
  const x = 320.44 + (token.x - 320.44) * spacing / 42 + 9.55 * Math.cos(phase / 30);
  const y = token.y - 12 * Math.sin((phase - 1.35) / 20);
  const angle = -2 * Math.sin((phase - 12) / 30);
  const diameter = 100 * lerpKeys(RISE, phase) * lerpKeys(FALL, exit);
  return { x, y, diameter, angle, z: slot === 1 ? 1 : 0 };
}

export function cueFrames(stagger: number) {
  const rate = stagger / (5 / 60);
  return new Set([5, 5 + 9 * rate, 190, 190 + 4 * exitRate(stagger), 190 + 11 * exitRate(stagger)]);
}
