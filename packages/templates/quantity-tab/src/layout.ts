// C199 数量角签的节奏（docs/templates/quantity-tab.md）。按参考片的帧号逐帧量（60 fps，138 帧）：
// 第 1 帧方块从一点长出来，第 9–14 帧 1.13 倍，第 21 帧回到原大；右下的数量第 22 帧以前是 ×1，之后数到 ×64（第 79 帧；每 3 帧读一次，按读数做折线），
// 第 46–79 帧数量的字长大到 1.36 倍；第 110–122 帧整体胀到 1.088 倍，第 133 帧收没。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 0.5, inEnd: 22, outStart: 110, outEnd: 134 };
/** 参考片里方块的大小（物品格边长，像素 / 1080）和中心、数量文字左下角的位置（相对画面中心，+y 向上） */
export const SLOT = 405;
export const CENTER: readonly [number, number] = [4, 4];
export const TEXT_ANCHOR: readonly [number, number] = [72, -158];
/** 数量文字一个字体像素多少设计单位（参考片开头数字高约 67 像素 / 1080） */
export const FONT_PX = 9.6;

const IN_KEYS: Keys = [[0.5, 0], [1, 0.152], [2, 0.391], [3, 0.609], [4, 0.826], [5, 0.935], [6, 1], [7, 1.065], [8, 1.087], [9, 1.13], [14, 1.13], [15, 1.109], [16, 1.087], [17, 1.065], [18, 1.043], [19, 1.043], [20, 1.022], [21, 1]];
const OUT_KEYS: Keys = [[110, 1], [111, 1.017], [113, 1.035], [114, 1.053], [116, 1.07], [117, 1.088], [122, 1.088], [123, 1.053], [124, 0.982], [125, 0.842], [126, 0.579], [127, 0.351], [128, 0.246], [129, 0.175], [130, 0.105], [131, 0.07], [132, 0.035], [133, 0]];
const TEXT_KEYS: Keys = [[46, 1], [79, 1.36]];
/** 参考片逐帧读出的数量（帧号，1–64）：大致每 9 帧 +10，步子是 +4、+3、+3 交替 */
const COUNT_KEYS: Keys = [[22, 1], [25, 4], [28, 8], [31, 11], [34, 14], [37, 18], [40, 21], [43, 24], [46, 28], [49, 31], [52, 34], [55, 37], [58, 41], [61, 44], [64, 47], [67, 51], [70, 54], [73, 57], [76, 61], [79, 64]];

export interface QuantityPose {
  /** 整体倍数（0 = 不见） */
  scale: number;
  /** 数量文字自己的倍数 */
  text: number;
  /** 当前的数量（整数） */
  value: number;
}

/** t 时刻的样子；overshoot 按参考片的 0.13 为 1 倍，只伸缩入场冲过头的部分 */
export function poseAt(t: number, win: Windows, from: number, to: number, overshoot: number): QuantityPose {
  if (t <= win.in.start || t >= win.out.end) return { scale: 0, text: 1, value: from };
  const f = refFrameAt(t, win, SEG);
  let s: number;
  if (f < SEG.inEnd) {
    const raw = lerpKeys(IN_KEYS, f);
    s = raw > 1 ? 1 + (raw - 1) * (overshoot / 0.13) : raw;
  } else s = lerpKeys(OUT_KEYS, f);
  // 按参考片的读数（1–64）换算到这一次的初值、终值；样本帧上和参考片一样，其余帧线性插值后四舍五入
  const p = (lerpKeys(COUNT_KEYS, f) - 1) / 63;
  return { scale: s, text: lerpKeys(TEXT_KEYS, f), value: Math.round(from + (to - from) * p) };
}

/** 数量的文字：“×”后面跟数字 */
export const quantityText = (v: number): string => `x${Math.max(0, Math.round(v))}`;

export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart, win, SEG);
