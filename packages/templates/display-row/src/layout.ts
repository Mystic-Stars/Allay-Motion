// C217 一字陈列。以解码序号为准，起点、拐点和收尾不含额外的透明片尾。
import type { ItemKeys } from '../../_lib/src/multi-item';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 86, outStart: 130, outEnd: 223 };
export const TAIL = 11 / 60;
export const UNIT_RATIO = 194 / 1080;
export const COLORS = ['yellow', 'red', 'magenta', 'purple', 'blue', 'cyan', 'light_blue', 'lime', 'white', 'default'] as const;

// 逐格跟踪底面前端的尖角。x 是在 640 宽画面量出的起始位置，后面每格错开八帧走相同的往返曲线。
const ORIGINS = [86.1, 139.3, 194, 248, 302, 356, 410.7, 467.1, 522.7, 578.7] as const;
const SWAY: Keys = [
  [1, 0], [6, -0.3], [14, -1.2], [24, -3.1], [36, -6.4], [48, -10.3], [60, -14.2],
  [72, -17.4], [84, -19.5], [96, -20], [108, -19], [120, -16.6], [132, -13.1], [142, -9.8], [151, -6.9],
];
const POP: Keys = [
  [1, 0], [2, 0.025], [3, 0.058], [4, 0.12], [5, 0.25], [6, 0.535], [7, 0.8], [8, 0.935],
  [9, 1], [10, 1.055], [11, 1.08], [12, 1.095], [13, 1.095], [14, 1.08], [15, 1.06], [16, 1.035], [19, 1],
];
const CLOSE: Keys = [
  [130, 1], [132, 1.015], [134, 1.05], [136, 1.08], [137, 1.095], [139, 1.095], [140, 1.08], [141, 1.03],
  [142, 0.805], [143, 0.5], [144, 0.318], [145, 0.212], [146, 0.14], [147, 0.085], [148, 0.052], [149, 0.028], [150, 0.013], [151, 0],
];
const DIRECT: Keys = [[140.5, 1], [141.5, 0.85], [142.5, 0.5], [143.5, 0.32], [144.5, 0.21], [145.5, 0.1], [146, 0]];

function tracks(rebound: boolean): readonly ItemKeys[] {
  return ORIGINS.map((origin, i) => {
    const delay = 8 * i;
    const scale: Keys = [
      ...POP.map(([f, v]) => [f + delay, rebound ? v : Math.min(1.06, v)] as const),
      ...(rebound ? CLOSE : DIRECT).map(([f, v]) => [f + delay, v] as const),
    ];
    const positions = Array.from({ length: 51 }, (_, k) => 1 + 3 * k);
    return {
      x: positions.map(f => [f + delay, 3 * (origin + lerpKeys(SWAY, f))] as const),
      y: positions.map(f => [f + delay, 540 - 10.1 * Math.cos((f - 32) * Math.PI / 63)] as const),
      s: scale,
      tilt: [[0, 0]],
    };
  });
}

/** 关闭回弹时保留快速收起，标准预设采用包含二次放大和小尺寸末段的实测轨迹。 */
export const TRACKS = tracks(false);
export const BOUNCE_TRACKS = tracks(true);
