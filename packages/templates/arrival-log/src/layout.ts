import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 88, outStart: 124, outEnd: 144 };
export const ARRIVALS = [3, 7, 15, 23, 30, 34, 38, 43, 47, 52, 56, 60, 65, 69];
export const SOUNDS = [10, 21, 30, 41, 52, 60, 80];
export const LINE = 18.3;

// 量的是首行上沿。滚出窗口以后，用仍可见的行反推位置，不能在窗口顶部停住首行。
function firstTop(f: number) {
  return lerpKeys([
    [3, 324], [7, 313], [11, 302], [15, 291], [20, 278], [26, 262], [30, 247],
    [38, 216], [47, 181], [51, 177], [52, 173], [56, 153], [60, 132], [65, 113],
    [69, 95], [70, 91], [72, 87.8],
  ], f);
}

export function logAt(f: number, heights: readonly number[], rows: number) {
  const end = ARRIVALS[heights.length - 1]!;
  const rise = firstTop(Math.min(f, end)) + heights.length * LINE;
  const bottom = lerpKeys([[end, rise], [end + 3, 344]], f);
  const exit = lerpKeys([[124, 0], [128, 1], [131, 5], [134, 14], [136, 22], [138, 35], [140, 55], [141, 69], [142, 87], [143, 114], [144, 146]], f);
  // 退出时上裁切线跟着窗口下移，已滚走的旧消息不能重新露出来。
  const top = 344 - rows * LINE + exit;
  // 尚未进场的行只预留一条基线，长消息在入场时才挤出上面的旧行。
  let y = bottom + exit;
  return heights.map((_, j) => {
    const index = heights.length - j - 1;
    const age = f - ARRIVALS[index]!;
    const height = heights[index]!;
    y -= age >= -0.5 ? height : LINE;
    // 最后一条的右沿从 x220 经 239、273、299 滑到 314。前两条明显更快。
    const slide = index < 2 ? 10 : index === 2 ? 16 : 20;
    const x = lerpKeys([[0, -94], [3, -75], [7, -48], [10, -29], [13, -15], [16, -6], [20, 0]], age * 20 / slide);
    const clip = f < 72 ? 360 : 344;
    return { index, x, y, top, bottom: clip, alpha: lerpKeys([[-0.5, 0], [-0.2, .91], [3, 1]], age), visible: age >= -0.5 && y + height > top + 1e-6 && y < clip };
  });
}
