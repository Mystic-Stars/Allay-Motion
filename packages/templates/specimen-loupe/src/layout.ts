// C183。坐标在 640 × 360 的画面中量，中心是可见像素的中心。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const CENTRES_X = [77.15, 160.5, 243.75, 323.75, 403.75, 483.75, 563.75] as const;
export const CENTRES_Y = [50, 410 / 3, 670 / 3, 310] as const;
export const COLS = CENTRES_X.length;
export const ROWS = CENTRES_Y.length;
export const SEG: RefSegments = { inStart: 1, inEnd: 160, outStart: 321, outEnd: 478 };

// 主弹跳严格每五帧一格。部分格子提前一帧露出一至四个像素。
const EARLY = new Set([8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27]);
export const onFrame = (k: number): number => 3 + 5 * k - (EARLY.has(k) ? 1 : 0);
export const outFrame = (k: number): number => 321 + k;
export const popTime = (win: Windows, k: number): number => timeAtRef(7 + 5 * k, win, SEG);
export const shrinkTime = (win: Windows, k: number): number => timeAtRef(345 + 4 * k, win, SEG);

// 以各格相对稳定面积的平方根拟合倍率。底色和眼睛跟随整个模型一起回弹。
const GROW: Keys = [
  [0, 0.055], [1, 0.128], [2, 0.263], [3, 0.521], [4, 0.79], [5, 0.929], [6, 1],
  [7, 1.047], [8, 1.072], [9, 1.083], [10, 1.085], [11, 1.083], [12, 1.073],
  [13, 1.05], [14, 1.033], [15, 1.02], [16, 1.013], [18, 1.006], [22, 1],
];
const SHRINK: Keys = [
  [0, 1], [2, 1.007], [3, 1.016], [4, 1.035], [5, 1.06], [6, 1.072], [7, 1.078],
  [8, 1.084], [9, 1.085], [12, 1.085], [13, 1.079], [14, 1.072], [15, 1.06],
  [16, 1.035], [17, 1.007], [18, 0.965], [19, 0.911], [20, 0.834], [21, 0.731],
  [22, 0.57], [23, 0.295], [24, 0.073], [24.7, 0],
];

export function cellScale(t: number, win: Windows, k: number, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const f = refFrameAt(t, win, SEG);
  const age = f - (3 + 5 * k);
  if (age < 0) {
    if (EARLY.has(k)) return Math.max(0, 0.055 + age * 0.032);
    return Math.max(0, 0.055 + age * 0.08);
  }
  const leaving = f - outFrame(k);
  const s = leaving >= 0 ? lerpKeys(SHRINK, leaving) : lerpKeys(GROW, age);
  return s > 1 ? 1 + (s - 1) * overshoot / 0.085 : s;
}

// 逐格测量的调色参数，依次为色相角、饱和度增量、亮度增量、对比度增量。
// 在合成的 sRGB 域中调节，保留彩色眼睛及各个高光的层次。
export const GRADES = [
  [1.0, -0.069, -0.012, 0.044],
  [30.0, 0.24, 0.087, -0.084],
  [53.8, 0.407, 0.089, -0.182],
  [76.2, 0.34, 0.024, -0.076],
  [123.0, 0.107, 0.054, -0.011],
  [149.4, 0.427, 0.092, -0.259],
  [-178.4, 0.23, -0.035, -0.201],
  [-150.0, 0.104, -0.093, 0.026],
  [-126.0, 0.063, -0.055, 0.064],
  [-102.6, 0.197, -0.03, 0.021],
  [-81.2, 0.216, -0.039, -0.06],
  [-54.6, 0.111, -0.08, -0.047],
  [-28.8, -0.06, -0.071, 0.099],
  [3.6, -0.42, 0.002, 0.004],
  [40.2, -0.58, -0.009, -0.041],
  [68.8, -0.748, -0.052, 0.01],
  [150.4, -0.803, 0.04, 0.11],
  [-161.0, -0.817, 0.115, 0.047],
  [-116.4, -0.8, 0.163, -0.016],
  [-61.0, -0.785, 0.123, -0.132],
  [6.2, -0.832, 0.009, -0.078],
  [87.6, -1.0, 0.081, -0.114],
  [87.4, -1.0, 0.364, -0.394],
  [105.0, -1.0, -0.063, 0.105],
  [-36.0, -0.999, -0.057, -0.286],
  [-80.6, -0.998, -0.236, -0.445],
  [-121.2, -1.0, -0.266, -0.326],
  [-69.0, -0.986, -0.697, -0.535],
] as const;
