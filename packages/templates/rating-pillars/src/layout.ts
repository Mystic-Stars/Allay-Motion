import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 99, outStart: 395, outEnd: 474 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function pillar(value: number, f: number) {
  const zero = 303;
  const height = 60 * clamp(value / 100) * clamp((f - 61) / 38);
  return { height, zero, cap: zero - height, digit: zero - height - 10, label: zero + 15 };
}
// f51 展品仍小，f60 已接近足高。框线从右上角向下、向左，最后画顶边。
export function displayAt(f: number) {
  return {
    scale: lerpKeys([[49, 0], [51, 0.12], [52, 0.23], [54, 0.72], [56, 0.93], [60, 1], [68, 1]], f),
    // 原片红刃上沿在 f98/201/305/408 约 y86，f150/254/357 约 y101。框本身不跟随展品。
    lift: 7.5 * Math.cos((f - 98) * 2 * Math.PI / 103.4),
    // 右上角白块的质心几乎不动，纵向亮度分布在 f425 后变宽。
    softness: lerpKeys([[410, 0], [422, 0.13], [428, 0.24], [435, 0.42], [440, 0.64], [450, 0.95], [453, 1]], f),
    fade: lerpKeys([[395, 0], [422, 0.33], [439, 0.63], [451, 0.89], [457, 1]], f),
    right: clamp((f - 53) / 4), bottom: clamp((f - 56) / 3), left: clamp((f - 58) / 4), top: clamp((f - 63) / 14),
  };
}
// 先为窄笔画和宽字留位，再按行宽等比缩小。不同字的纵向挤出保持一致。
export function titleLayout(letters: string[], second: boolean) {
  const gap = second ? 10 / 3 : 10 / 7;
  const widths = letters.map(ch => {
    if (/^[Iil1 ]$/.test(ch)) return second ? 14 : 6;
    if (/^[WM]$/.test(ch)) return second ? 38 : 18;
    return second ? (ch === 'C' ? 32 : 30) : 14;
  });
  const width = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, letters.length - 1);
  const scale = Math.min(1, (second ? 140 : 114) / Math.max(1, width));
  let cursor = -width / 2;
  return widths.map(w => {
    const x = (cursor + w / 2) * scale;
    cursor += w + gap;
    return { x, width: w * scale };
  });
}
export function titleAt(f: number, second: boolean, index: number, count: number) {
  const start = second ? 56 : 46;
  const run = second ? 13 : 15;
  return clamp((f - start - run * index / Math.max(1, count - 1)) / (second ? 5 : 4));
}
// 两侧上沿的短线同步沿顺时针方向走一圈，尾端在右上角收短，最后由左侧补齐缺口。
// 左框第二行出现时把下沿向下撑开，右框从一开始就给第二行留了位置。
export function noteAt(f: number, right: boolean) {
  const t = f - (right ? 238 : 124);
  const top = right
    ? lerpKeys([[-15, 192.5], [-10, 192], [-8, 191], [-4, 190], [0, 188], [4, 184], [8, 179],
      [12, 175], [16, 173], [22, 171.5], [30, 170]], t)
    : lerpKeys([[-7, 193], [-1, 191], [0, 190], [2, 188], [4, 185], [6, 182], [8, 179.5],
      [10, 177.5], [12, 175], [16, 173], [22, 171], [30, 170]], t);
  const bottom = right ? top + 48 : lerpKeys([[-6, 204], [-3, 204], [0, 208], [2, 215], [5, 216],
    [10, 213], [11, 213], [12, 233], [14, 233], [16, 232], [18, 231], [20, 229], [22, 226],
    [24, 223], [26, 221], [28, 220], [30, 219], [32, 218]], t);
  const start = right
    ? lerpKeys([[-16, 96], [-12, 97], [-8, 100], [-4, 106], [0, 117], [2, 130], [4, 144], [6, 152], [10, 160], [16, 165], [20, 166]], t)
    : lerpKeys([[-7, 24], [-3, 24], [-1, 31], [0, 45], [1, 58], [2, 68], [3, 72], [4, 83], [5, 95], [6, 102], [7, 112],
      [8, 129], [9, 145], [10, 155], [11, 161], [12, 162], [20, 166]], t);
  const end = right
    ? lerpKeys([[-16, 96], [-15, 99], [-12, 103], [-10, 108], [-8, 114], [-4, 133], [-2, 148], [0, 166]], t)
    : lerpKeys([[-7, 24], [-3, 30], [-1, 41], [0, 63], [1, 77], [2, 87], [3, 87], [4, 96], [5, 107], [6, 113], [7, 121],
      [8, 138], [9, 154], [10, 161], [11, 166]], t);
  const up = clamp((t - 10.3) / 1.2);
  const down = right ? lerpKeys([[0, 0], [2, 0.74], [3, 1]], t) : clamp(t / 3);
  const lower = right ? lerpKeys([[3, 0], [4, 22], [6, 57], [8, 99], [10, 158], [10.3, 166]], t)
    : lerpKeys([[3, 0], [6, 38], [8, 81], [10, 153], [11, 163], [12, 166]], t);
  const upper = lerpKeys([[11.5, 0], [12, 31], [14, 95], [16, 129], [18, 148], [20, 159], [24, 166]], t);
  const fill = right
    ? lerpKeys([[-14, 0], [-8, 22], [-4, 64], [-2, 94], [0, 113], [2, 126], [6, 142], [12, 153], [22, 158]], t)
    : lerpKeys([[-7, 0], [-5, 9], [-3, 13], [0, 40], [2, 63], [6, 94], [8, 120], [10, 140], [12, 150], [20, 158]], t);
  return { top, bottom, start, end, up, down, lower, upper, fill };
}

export function noteLetter(f: number, right: boolean, second: boolean, fraction: number) {
  const start = right ? (second ? 251 : 236) : (second ? 134 : 120);
  const age = f - start - fraction * (second ? 8 : 11);
  return { scale: clamp(age / 6), drop: 10 * (1 - clamp(age / 10)) };
}

// 槽底右端也在移动，先向左画下沿，再绕左上角闭合。槽内透出红雾。
export function trayAt(f: number) {
  const start = lerpKeys([[57, 360], [58, 358], [59, 349], [60, 337], [61, 321], [62, 299], [63, 271]], f);
  const end = lerpKeys([[57, 360], [58, 362], [60, 362], [62, 364], [64, 365], [68, 368], [80, 369]], f);
  const left = 24 * clamp((f - 63) / 0.9);
  const top = lerpKeys([[63.9, 0], [64, 4], [65, 25], [66, 41], [67, 53], [68, 62], [69, 69], [70, 75], [72, 98]], f);
  return { start, end, left, top, right: 24 * clamp((f - 72) / 2) };
}

export function gemScale(f: number, i: number) {
  const age = f - [73, 79, 85, 93, 103][i]!;
  // 亮区面积随边长平方变化。第二枚比第一枚早一帧触顶。
  return lerpKeys([[0, 0], [1, i === 1 ? 0.99 : 0.87], [2, i === 1 ? 1.34 : 1.22],
    [3, i === 1 ? 1.38 : 1.34], [4, 1.35], [5, 1.34], [6, 1.3], [7, 1.21], [8, 1.08], [9, 1.02], [10, 1]], age);
}

// 参考片 172 的圆窗在 60×60 个矩形格内按面积渐显。单位为 640×360 的像素。
// 用绿色通道估计格内覆盖率，绕开上方先于圆窗出现的字和后段被物品遮住的格子。
export function iris(f: number) {
  return lerpKeys([
    [28, 0], [29, 1.85], [30, 2.45], [31, 3.2], [32, 4.9], [33, 7.1], [34, 8.7], [35, 11.7],
    [36, 14.5], [37, 17.9], [38, 21.3], [39, 25.7], [40, 30.5], [41, 36.7], [42, 43.2],
    [43, 50.9], [44, 60.4], [45, 71.5], [46, 84.5], [47, 100.5], [48, 119], [49, 141.7],
    [50, 165.8], [51, 190], [52, 212.2], [53, 231.5], [54, 248.1], [55, 262.4], [56, 274.9],
    [57, 286], [58, 295.7], [59, 304.5], [60, 312.2], [61, 319.2], [62, 325.7], [63, 331.4],
    [64, 336.5], [66, 345.7], [68, 353.3], [70, 359.8], [71, 363.4], [72, 366], [73, 375],
    [440, 375], [441, 366.4], [442, 363], [443, 359.4], [444, 355], [445, 349.6], [446, 343],
    [447, 334.6], [448, 324.1], [449, 310.5], [450, 292.7], [451, 268.1], [452, 232.9],
    [453, 181], [454, 138], [455, 101.6], [456, 77.3], [457, 60], [458, 45], [459, 35.6],
    [460, 27.6], [461, 20], [462, 14.5], [463, 10], [464, 6.3], [465, 0],
  ], f);
}

// 轴线上的实心半径归零后，中央四格仍有余光。其亮度按空底与闭合前同一格的差归一。
export function windowAt(f: number) {
  const tail = lerpKeys([[463, 0], [464, .71], [465, .4], [466, .2], [467, 0]], f);
  return { radius: iris(f), tail, open: f > 28.5 && f < 466.5 };
}
