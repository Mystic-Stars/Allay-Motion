// C199。参考片 60 fps，画面以中心为缩放原点，数字与盒子共用一条曲线。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

const SEG: RefSegments = { inStart: 1, inEnd: 22, outStart: 110, outEnd: 136 };
export const FONT_PX = 9.27;
export const LABEL_X = 141.8;
export const LABEL_TOP = -105;
export const BOX_SIDE = 244.5;
export const BOX_HEIGHT = 239;
export const LID_EDGE = BOX_HEIGHT * Math.sqrt(3) / 4 - BOX_SIDE * Math.SQRT2 / 4;

// 相机对着盒心，倾斜投影下两条盖沿都是一横两纵的倒数斜率。
// 由三面非色带区的中间调换算为线性增益，原版纹理仍决定明暗细节。
export const FACE_GAIN = {
  top: [1.83, 1.04, 2.34],
  left: [2.26, 1.09, 3.15],
  right: [1.69, 0.87, 2.22],
} as const;
export const DEFAULT_ITEM = 'minecraft:purple_shulker_box';

// 由色彩轮廓面积的平方根拟合，数字换位会遮住少量盒角，另用顶、底边校准。
const SCALE: Keys = [
  [0.5, 0], [1, 0.158], [2, 0.385], [3, 0.606], [4, 0.797], [5, 0.934], [6, 1.012],
  [7, 1.06], [8, 1.093], [9, 1.113], [10, 1.126], [11, 1.13], [12, 1.129], [13, 1.124],
  [14, 1.11], [16, 1.08], [19, 1.028], [21, 1.006], [22, 1],
  [30, 1], [40, 1.007], [46, 1.014], [52, 1.026], [56, 1.044], [60, 1.063],
  [62, 1.08], [64, 1.1], [66, 1.123], [68, 1.155], [70, 1.182], [72, 1.197],
  [74, 1.205], [76, 1.214], [79, 1.219], [83, 1.22], [108, 1.22], [109, 1.221],
  [110, 1.23], [111, 1.241], [114, 1.291], [116, 1.31], [118, 1.325], [120, 1.33],
  [121, 1.329], [122, 1.319], [123, 1.286], [124, 1.209], [125, 1.032], [126, 0.692],
  [127, 0.437], [128, 0.302], [129, 0.21], [130, 0.148], [131, 0.101], [132, 0.067],
  [133, 0.039], [134, 0],
];

export function poseAt(t: number, win: Windows, from: number, to: number, overshoot: number) {
  // 第 1 帧已经可见，仅为第 0 帧的最大快门留半帧。
  if (t <= win.in.start / 2 || t >= win.out.end) return { scale: 0, value: from };
  const f = refFrameAt(t, win, SEG);
  const s = lerpKeys(SCALE, f);
  const scale = f < SEG.inEnd && s > 1 ? 1 + (s - 1) * (overshoot / 0.13) : s;
  const progress = Math.max(0, Math.min(1, (Math.round(f) - 22) / 57));
  return { scale, value: Math.round(from + (to - from) * progress) };
}

/** 实测换位时以字符串中心为锚，四位数时让外侧继续伸长。 */
export function labelLeft(width: number): number {
  return LABEL_X - Math.min(width / 2, FONT_PX * 9);
}

export const quantityText = (v: number): string => `x${Math.max(0, Math.round(v))}`;
export const appearAt = (win: Windows): number => timeAtRef(1, win, SEG);

// 读数与盒身一起向中心收回。限制高速段的径向采样跨度，不跨帧读取其它读数。
const SPREAD: Keys = [
  [1, 0.36], [2, 0.19], [3, 0.105], [5, 0.04], [8, 0.007], [11, 0],
  [122, 0], [123, 0.012], [124, 0.034], [125, 0.082], [126, 0.175], [127, 0.184],
  [129, 0.16], [132, 0.21], [133, 0.28], [134, 0],
];
export function radialSpread(t: number, win: Windows) {
  return t <= win.in.start / 2 || t >= win.out.end ? 0 : lerpKeys(SPREAD, refFrameAt(t, win, SEG));
}
