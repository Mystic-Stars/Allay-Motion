// C197 物品背光片的节奏（docs/templates/halo-backplate.md）。按参考片的帧号逐帧量（60 fps，284 帧；和第 0 帧做差求包围盒，
// 稳住时圆片直径 568 像素 / 1080）：第 2 帧圆片从一点长出来，第 19–20 帧冲到 1.141 倍，第 25 帧回到原大、第 28–30 帧略缩到 0.944、
// 第 35 帧回到原大；物品第 13 帧起出现，跟着圆片一起缩放；第 249–276 帧一起收成一点。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 40, outStart: 240, outEnd: 277 };
/** 稳住时圆片直径（参考片 568 / 1080） */
export const DISC_DIAMETER = 568;
/** 物品第几帧出现 */
export const ITEM_FROM = 13;

const SCALE_KEYS: Keys = [[1.5, 0], [2, 0.099], [3, 0.113], [4, 0.141], [5, 0.169], [6, 0.197], [7, 0.254], [8, 0.296], [9, 0.352], [10, 0.423], [11, 0.521], [12, 0.634], [13, 0.775], [14, 0.915], [15, 0.972], [16, 1.028], [17, 1.085], [18, 1.127], [19, 1.141], [20, 1.141], [21, 1.127], [22, 1.099], [23, 1.07], [24, 1.042], [25, 1], [26, 1], [27, 0.972], [28, 0.944], [30, 0.944], [32, 0.958], [34, 0.972], [35, 1], [249, 1], [250, 0.986], [252, 0.972], [254, 0.958], [256, 0.944], [257, 0.93], [258, 0.915], [259, 0.901], [260, 0.887], [261, 0.873], [262, 0.859], [263, 0.831], [264, 0.803], [265, 0.775], [266, 0.718], [267, 0.69], [268, 0.634], [269, 0.549], [270, 0.465], [271, 0.352], [272, 0.225], [273, 0.127], [274, 0.056], [275, 0.028], [276, 0]];

export interface BackplatePose {
  /** 圆片的倍数（0 = 不见） */
  disc: number;
  /** 物品的倍数（0 = 不见；第 13 帧之前没有） */
  item: number;
}

/** t 时刻的倍数；overshoot 按参考片的 0.141 为 1 倍伸缩冲过头的部分 */
export function poseAt(t: number, win: Windows, overshoot: number): BackplatePose {
  if (t <= win.in.start || t >= win.out.end) return { disc: 0, item: 0 };
  const f = refFrameAt(t, win, SEG);
  const raw = lerpKeys(SCALE_KEYS, f);
  const s = f < 30 && raw > 1 ? 1 + (raw - 1) * (overshoot / 0.141) : raw;
  return { disc: s, item: f >= ITEM_FROM ? s : 0 };
}

export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart, win, SEG);
export const itemAt = (win: Windows): number => timeAtRef(ITEM_FROM, win, SEG);
