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
  [-0.0936, -0.0986, -0.0171, 0.05],
  [30.1111, 0.1731, 0.0801, -0.0786],
  [54.1897, 0.3306, 0.0808, -0.1786],
  [77.577, 0.286, 0.0196, -0.0857],
  [124.1844, 0.0521, 0.0538, -0.0154],
  [150.9528, 0.3671, 0.0975, -0.2485],
  [-178.2129, 0.212, -0.0408, -0.2185],
  [-149.59, 0.0732, -0.0991, 0.0012],
  [-124.6554, 0.0202, -0.0536, 0.055],
  [-100.4779, 0.1801, -0.0314, 0.0054],
  [-79.7146, 0.2467, -0.057, -0.1063],
  [-54.8279, 0.1216, -0.0986, -0.0734],
  [-28.4891, -0.0797, -0.0716, 0.1238],
  [3.3312, -0.4519, -0.003, 0.032],
  [36.7251, -0.6082, -0.0171, -0.0309],
  [58.6532, -0.7695, -0.0618, 0.0134],
  [149.8562, -0.8013, 0.0335, 0.1071],
  [-154.5662, -0.839, 0.1312, 0.0526],
  [-134.3528, -0.8172, 0.1546, 0.0454],
  [-59.6244, -0.7765, 0.1292, -0.1108],
  [12.6768, -0.8427, -0.0105, -0.033],
  [32.9547, -1.0, 0.1627, -0.2584],
  [33.3152, -0.9982, 0.5188, -0.5003],
  [25.487, -0.9899, -0.0226, -0.0692],
  [18.8754, -0.9824, -0.1776, -0.2002],
  [-137.2503, -1.0, -0.1815, -0.3562],
  [-103.0183, -1.0, -0.2798, -0.3662],
  [-83.5968, -1.0, -0.7931, -0.5912],
] as const;


// 640 × 360 实拍与第 240 帧逐格配准，图腾等比收进约 1.1%，其他物品保持原尺寸。
export const TOTEM_SIZE = 79.1;

// 进场前一格的曝光只覆盖中心几像素。保留主体弹跳曲线，单独控制该次曝光。
// 浅白格在第 112 帧与背景的差值不足以识别，保持空白。
const LEAD = [
  .19, .27, .25, .29, .31, .32, .4, .42, .64, .45, .48, .46, .47, .38,
  .43, .29, .24, .25, .26, .18, .17, .3, 0, .18, .24, .33, .39, .43,
] as const;

export function cellExposure(t: number, win: Windows, k: number, overshoot: number) {
  const scale = cellScale(t, win, k, overshoot);
  if (t <= win.in.start || t >= win.out.end) return { scale: 0, opacity: 0 };
  const age = refFrameAt(t, win, SEG) - (3 + 5 * k);
  if (age >= 0) return { scale, opacity: scale > 0 ? 1 : 0 };
  const lead = LEAD[k]!;
  const opacity = lerpKeys([[-1.5, 0], [-1, lead], [0, 1]], age);
  const exposed = lerpKeys([[-1.5, 0], [-1, .024], [0, .055]], age);
  return { scale: opacity > 1e-8 ? Math.max(exposed, scale) : 0, opacity };
}
