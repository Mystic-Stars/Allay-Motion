// C207 物件挂牌的节奏（docs/templates/inventory-nameplate.md）。按参考片的帧号逐帧量（60 fps，123 帧；和第 0 帧做差求包围盒，
// 稳住时塔和名牌合起来高 664 像素 / 1080，中心在 (952, 516)）：第 5 帧从一点长出来，第 15–16 帧 1.084 倍，第 18 帧回到原大；
// 停着；第 99–118 帧收成一点。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 4.5, inEnd: 18, outStart: 98, outEnd: 119 };
/** 参考片里（1080 高）：结构的投影高、整体（结构 + 名牌）的中心、结构中心和名牌中心相对整体中心的偏移（+y 向上） */
export const STRUCTURE_HEIGHT = 598;
export const GROUP_CENTER: readonly [number, number] = [-8, 24];
export const STRUCTURE_OFFSET: readonly [number, number] = [0, -33];
export const TAG_OFFSET: readonly [number, number] = [0, 296];
/** 名牌一个字体像素多少设计单位（参考片“Custom Text”宽约 485 像素） */
export const TAG_FONT_PX = 7.9;

const SCALE_KEYS: Keys = [[4.5, 0], [5, 0.036], [6, 0.157], [7, 0.373], [8, 0.59], [9, 0.723], [10, 0.819], [11, 0.892], [12, 0.94], [13, 1], [14, 1.048], [15, 1.084], [16, 1.084], [17, 1.048], [18, 1], [98, 1], [99, 0.976], [100, 0.976], [101, 0.952], [102, 0.952], [103, 0.928], [104, 0.916], [105, 0.892], [106, 0.867], [107, 0.843], [108, 0.807], [109, 0.759], [110, 0.711], [111, 0.639], [112, 0.578], [113, 0.47], [114, 0.361], [115, 0.229], [116, 0.133], [117, 0.06], [118, 0]];

/** t 时刻的倍数（0 = 不见）；overshoot 按参考片的 0.084 为 1 倍，只伸缩入场冲过头的部分 */
export function scaleAt(t: number, win: Windows, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const f = refFrameAt(t, win, SEG);
  const s = lerpKeys(SCALE_KEYS, f);
  return f < SEG.inEnd && s > 1 ? 1 + (s - 1) * (overshoot / 0.084) : s;
}

export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart, win, SEG);
