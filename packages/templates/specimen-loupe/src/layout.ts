// C183 整物放大窗的格子和节奏（docs/templates/specimen-loupe.md）。按参考片的帧号逐帧量（60 fps，480 帧；
// 每格和第 0 帧做差求物体包围盒的高，稳住时 228 像素 / 1080）：7 列 × 4 行，按行从左到右，第 k 个在第 3 + 4.963·k 帧冒出来，
// 6 帧长满、冲到 1.07 倍、第 16 帧回到原大；退出时第 k 个从第 321 + k 帧起先胀到 1.07 倍，再在 24 帧里收没。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const COLS = 7;
export const ROWS = 4;
/** 参考片里格子的中心（1920 × 1080）：x = 230 + 250·列，y = 150 + 260·行 */
export const CELL_X0 = 230;
export const CELL_DX = 250;
export const CELL_Y0 = 150;
export const CELL_DY = 260;
/** 稳住时物体高（参考片 228 / 1080） */
export const ITEM_HEIGHT = 228;
/** 参考片每格的平均颜色（第 240 帧取样，按行从左到右） */
export const TINTS: readonly string[] = ['#AD8C50', '#A9B953', '#88C455', '#62C358', '#55BC9C', '#57A8B6', '#5574B3', '#5847AE', '#7A3EAC', '#A03DA9', '#AE428D', '#AB4663', '#A85B49', '#998761', '#8C9871', '#81947D', '#7C8F8F', '#7F8390', '#887B8E', '#8E7D85', '#8D887E', '#A4A4A4', '#C4C5C4', '#8A8B8B', '#6E706F', '#535553', '#424843', '#28312A'];

export const SEG: RefSegments = { inStart: 1, inEnd: 153, outStart: 321, outEnd: 373 };
/** 第 k 个冒出来的帧、开始退出的帧 */
export const onFrame = (k: number): number => 3 + 4.963 * k;
export const outFrame = (k: number): number => 321 + k;

/** 冒出来：相对冒出那一帧的帧数 → 倍数 */
const POP_IN: Keys = [[-0.5, 0], [0, 0.035], [1, 0.123], [2, 0.263], [3, 0.509], [4, 0.789], [5, 0.93], [6, 1], [7, 1.035], [8, 1.07], [12, 1.07], [13, 1.035], [15, 1.017], [16, 1]];
/** 退出：相对开始退出那一帧的帧数 → 倍数 */
const POP_OUT: Keys = [[0, 1], [3, 1.017], [4, 1.035], [5, 1.07], [14, 1.07], [15, 1.053], [16, 1.035], [17, 1], [18, 0.965], [19, 0.912], [20, 0.825], [21, 0.72], [22, 0.58], [23, 0.3], [24, 0.053], [24.5, 0]];

/** 第 k 个在 t 时刻的倍数（0 = 不见）；overshoot 按参考片的 0.07 为 1 倍 */
export function cellScale(t: number, win: Windows, k: number, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const f = refFrameAt(t, win, SEG);
  const o = outFrame(k);
  const s = f >= o ? lerpKeys(POP_OUT, f - o) : lerpKeys(POP_IN, f - onFrame(k));
  return s > 1 ? 1 + (s - 1) * (overshoot / 0.07) : s;
}

export const firstPop = (win: Windows): number => timeAtRef(onFrame(0), win, SEG);
export const popTime = (win: Windows, k: number): number => timeAtRef(onFrame(k), win, SEG);
