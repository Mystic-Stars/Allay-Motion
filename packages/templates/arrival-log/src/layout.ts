import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 88, outStart: 124, outEnd: 143 };
export const ARRIVALS = [3, 7, 15, 23, 30, 34, 38, 43, 47, 52, 56, 60, 65, 69];
export const SOUNDS = [10, 21, 30, 41, 52, 60, 80];
export const LINE = 18.3;

// 量的是首行上沿。滚出窗口以后，用仍可见的行反推位置，不能在窗口顶部停住首行。
function firstTop(f: number) {
  return lerpKeys([
    [3, 326], [7, 313], [11, 302], [15, 291], [20, 278], [26, 262], [30, 247],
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
    const x = lerpKeys([[-0.5, -94], [0, -78], [1, -52], [3, -30], [5, -19], [8, -9], [12, -3], [19, 0]], age);
    const clip = f < 72 ? 360 : 344;
    return { index, x, y, top, bottom: clip, alpha: lerpKeys([[-0.5, 0], [0, 0.36], [3, 0.78], [9, 1]], age), visible: age >= -0.5 && y + height > top + 1e-6 && y < clip };
  });
}
