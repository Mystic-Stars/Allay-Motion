import type { Keys } from '../../_lib/src/ref-track';

// 命中关键帧时直接取表值，避免浮点加减改变角度或透明度的末位。
function lerpKeys(keys: Keys, f: number): number {
  for (let i = 0; i < keys.length; i++) {
    const [end, to] = keys[i]!;
    if (f > end) continue;
    if (i === 0 || f === end) return to;
    const [start, from] = keys[i - 1]!;
    return from + ((to - from) * (f - start)) / (end - start);
  }
  return keys.at(-1)?.[1] ?? 0;
}

export const SEG = { inStart: 1, inEnd: 40, outStart: 235, outEnd: 368 };
// 共用九行点格。最高位在左，1 仍占一个完整字位。
const GLYPHS = [
  [62,127,99,99,99,99,99,127,62], [14,30,30,14,14,14,14,14,14],
  [126,127,7,127,127,112,112,127,127], [126,127,7,126,127,15,15,127,126],
  [99,99,99,99,127,127,3,3,3], [127,127,96,126,127,3,3,127,126],
  [62,126,96,126,127,99,99,127,62], [127,127,3,6,12,12,24,24,24],
  [62,127,99,99,62,99,99,127,62], [62,127,99,99,127,63,3,63,62],
];
export function pixel(n: number, x: number, y: number) {
  if (n < 1 || x < 0 || x >= 15 || y < 0 || y >= 9) return 0;
  const col = n === 10 ? x % 8 : x - 4;
  if (col < 0 || col > 6) return 0;
  const digit = n === 10 ? Number(x < 8) : n;
  return (GLYPHS[digit]![y]! >> (6 - col)) & 1;
}
export function beatAt(f: number, start: number, descending: boolean) {
  const boundaries = start === 3 ? [0, 81, 156, 235] : Array.from({ length: start + 1 }, (_, i) => 235 * i / start);
  let index = 0;
  while (index < start && f >= boundaries[index + 1]!) index++;
  if (index === start) return { value: 0, next: 0, mix: 0, scale: 0, alpha: 0, index };
  const value = descending ? start - index : index + 1;
  const age = (f - boundaries[index]!) * (start === 3 ? 1 : start / 3);
  const left = (boundaries[index + 1]! - f) * (start === 3 ? 1 : start / 3);
  const next = index + 1 === start ? 0 : descending ? value - 1 : value + 1;
  const mix = descending && next ? lerpKeys([[0, 1], [9, 0]], left) : 0;
  const scale = index > 0 ? 1 : lerpKeys(HEIGHT, age) / 134;
  return { value, next, mix, scale, alpha: descending && next ? 1 : lerpKeys([[0, 0], [2, 0.14], [5, 0.65], [10, 1]], left), index };
}
export function dotAt(beat: ReturnType<typeof beatAt>, x: number, y: number) {
  return pixel(beat.value, x, y) * (1 - beat.mix) + pixel(beat.next, x, y) * beat.mix;
}

const HEIGHT: Keys = [
  [4, 0], [5, 3], [6, 6], [8, 12], [9, 17], [10, 23], [11, 31], [15, 63],
  [17, 75], [19, 85], [20, 88], [22, 95], [25, 104], [30, 114], [35, 120],
  [40, 126], [45, 128], [50, 132], [55, 132], [60, 134],
];
const FADE: Keys = [
  [0, 1], [1, 0.964], [2, 0.871], [3, 0.732], [4, 0.583], [5, 0.464],
  [6, 0.379], [7, 0.316], [8, 0.265], [10, 0.19], [12, 0.142], [14, 0.105],
  [17, 0.058], [21, 0],
];

// 正数三拍的旧字渐隐和新字长大有交叠，各自在原片帧坐标中求值。
export function digitAt(f: number, index: number, start: number) {
  const phase = start === 3 ? f : f * start / 3;
  const origin = start === 3 ? [0, 79, 155][index]! : index * 235 / 3;
  const age = phase - origin;
  const fadeStart = start === 3 ? [71.6, 148, 223.4][index]! : origin + 71;
  const elapsed = phase - fadeStart;
  const scale = lerpKeys(HEIGHT, age) / 134;
  const alpha = lerpKeys(FADE, elapsed);
  // 初生时只有几像素，旧稿的冷色两拍一下子就有整笔的饱和度。
  const reveal = lerpKeys([[4, 0], [5, index === 0 ? 1 : .59], [6, index === 0 ? 1 : .86], [8, 1]], age);
  const shift = start === 3 ? [-.73, -.65, -.84][index]! : 0;
  return { scale, alpha: alpha * reveal, x: -5 - 2 * scale + shift, y: -2.5 + 0.5 * scale };
}

const WORD_TOP: Keys = [
  [240, 369], [241, 352], [242, 336], [243, 317], [245, 281], [247, 252],
  [248, 240], [249, 230], [250, 220], [252, 204], [254, 190], [257, 174],
  [259, 166], [261, 158], [264, 148], [267, 141], [270, 134], [273, 129],
  [276, 125], [279, 122], [282, 119], [285, 117], [286, 117], [287, 128],
  [288, 125], [289, 119], [290, 113], [291, 107], [292, 103], [293, 103],
  [294, 107], [295, 112], [296, 116], [297, 120], [298, 122], [299, 120], [300, 116], [302, 112],
];
const WORD_X: Keys = [
  [240, -8], [263, -8], [267, -7], [286, -7], [287, -19], [288, -19],
  [289, -12], [290, -4], [291, 2], [292, 5], [293, 3], [294, -4], [295, -10],
  [296, -13], [297, -10], [298, -5], [299, -2], [300, -2], [301, -4],
];

export function finishAt(f: number) {
  return {
    x: lerpKeys(WORD_X, f),
    y: 114 - lerpKeys(WORD_TOP, f),
    alpha: lerpKeys([[240, 0], [241, 1], [300, 1], [301, 0.56], [302, 0]], f),
    // 环形强光的内外边界独立变化。退场时只剩右上方的橙色弧段。
    radius: lerpKeys([[289, 0], [290, 2], [292, 3], [294, 2], [295, 23], [297, 24], [298, 41],
      [299, 41], [300, 59], [301, 111], [302, 191], [303, 265], [304, 294],
      [305, 335], [306, 349], [307, 361], [308, 399], [310, 446], [319, 446], [322, 381],
      [323, 346], [324, 300], [325, 230], [326, 172], [327, 126], [328, 0]], f),
    inner: lerpKeys([[299, 0], [300, 32], [301, 54], [302, 94], [303, 198], [304, 220],
      [305, 291], [306, 301], [307, 310], [308, 353], [309, 366], [310, 406],
      [319, 406], [322, 374], [323, 340], [324, 294], [325, 224], [326, 166], [327, 120], [328, 0]], f),
    core: lerpKeys([[299, 0], [300, 20], [301, 32], [302, 55], [303, 85], [304, 94],
      [305, 118], [306, 123], [307, 126], [308, 142], [309, 143], [310, 155], [312, 155],
      [313, 146], [314, 145], [315, 129], [317, 124], [318, 101], [319, 99], [320, 69],
      [322, 62], [323, 36], [324, 31], [325, 12], [326, 7], [327, 6], [328, 0]], f),
    angle: lerpKeys([[300, -29], [301, -27.9], [302, -27.8], [303, -13.9], [304, -13.6],
      [305, -1.1], [307, -2], [308, 6.3], [309, 6.3], [310, 12.4], [312, 12.4],
      [313, 17.7], [314, 17.7], [315, 21.7], [317, 21.7], [318, 24.8], [319, 24.8],
      [320, 27.2], [322, 27.2], [323, 29], [325, 30], [327, 30.5]], f),
    reach: lerpKeys([[299, 0], [300, 84], [301, 158], [302, 282], [303, 363],
      [304, 410], [322, 410], [324, 385], [325, 339], [326, 233], [327, 179], [328, 0]], f),
    fade: lerpKeys([[299, 0], [300, 0.13], [301, 0.28], [302, 0.57], [303, 0.9], [305, 1],
      [310, 0.9], [315, 0.67], [320, 0.5], [324, 0.36], [325, 0.17], [327, 0.1], [328, 0]], f),
  };
}

// 自建粒子。每条光迹的采样点为原片帧号、上沿、下沿，以免移到画外时长度突变。
type Streak = {
  x: number;
  width: number;
  alpha: number;
  path: readonly (readonly [number, number, number])[];
};

export const PARTICLES = {
  flame: { cell: 5.1, speed: 4.8, brightness: 1.12 },
  color: '#54FF00',
  streaks: [
    { x: 186, width: 12, alpha: 0.2, path: [[230, 266, 266], [234, 274, 288], [238, 293, 324], [242, 324, 382], [245, 362, 416]] },
    { x: 237, width: 13, alpha: 0.31, path: [[230, 57, 57], [231, 57, 79], [236, 72, 117], [240, 101, 173], [244, 158, 259], [247, 223, 335], [252, 360, 469]] },
    { x: 314, width: 12, alpha: 0.24, path: [[231, 200, 200], [236, 201, 234], [240, 230, 301], [244, 281, 389], [248, 365, 460]] },
    { x: 403, width: 13, alpha: 0.31, path: [[230, 14, 14], [236, 28, 51], [240, 51, 96], [244, 93, 165], [248, 165, 274], [252, 266, 390], [255, 364, 450]] },
    { x: 403, width: 13, alpha: 0.3, path: [[230, 287, 287], [234, 295, 324], [238, 317, 376], [242, 362, 430]] },
    { x: 474, width: 24, alpha: 0.22, path: [[230, 123, 123], [234, 123, 165], [238, 132, 209], [242, 166, 279], [245, 216, 353], [248, 295, 425], [250, 364, 491]] },
    { x: 141, width: 25, alpha: 0.22, path: [[242, -138, -4], [246, -4, 128], [250, 129, 259], [254, 259, 345], [259, 362, 410]] },
    { x: 288, width: 12, alpha: 0.27, path: [[243, -63, -20], [246, 13, 61], [249, 93, 159], [252, 195, 271], [256, 356, 428]] },
    { x: 160, width: 12, alpha: 0.45, path: [[248, -65, -3], [251, -13, 72], [254, 79, 165], [258, 230, 288], [262, 375, 395]] },
    { x: 416, width: 12, alpha: 0.19, path: [[248, -8, -1], [250, 50, 79], [253, 144, 179], [257, 262, 290], [261, 354, 371]] },
    { x: 250, width: 12, alpha: 0.23, path: [[253, 6, 6], [256, 6, 96], [258, 21, 165], [261, 107, 262], [264, 216, 351], [269, 362, 430]] },
    { x: 377, width: 13, alpha: 0.41, path: [[251, -94, -4], [255, -53, 86], [258, 8, 152], [261, 86, 216], [265, 174, 281], [269, 261, 335], [278, 362, 372]] },
    { x: 172, width: 12, alpha: 0.18, path: [[256, 8, 8], [260, 8, 144], [263, 109, 244], [267, 252, 341], [271, 361, 403]] },
  ] satisfies Streak[],
};

export function streakAt(f: number, { path }: Streak) {
  if (f < path[0]![0] || f > path[path.length - 1]![0]) return null;
  for (let i = 1; i < path.length; i++) {
    const [end, top, bottom] = path[i]!;
    if (end < f) continue;
    if (f === end) return { top, bottom };
    const [start, y0, y1] = path[i - 1]!;
    const k = (f - start) / (end - start);
    return { top: y0 + k * (top - y0), bottom: y1 + k * (bottom - y1) };
  }
  return null;
}

// 大字以字面左上角为原点。折角由几段矩形相交，边缘留出窄的斜切口。
export function blockInk(value: number, x: number, y: number): boolean {
  if (value === 1) {
    if (x < 16 && (y < 8 || y >= 50)) return false;
    if (x < 8 && y < 16) return false;
    if (x > 45 && Math.abs(y - 33) < (x - 45) * 0.32) return false;
    return y < 122 || x < 40 || x > 40 + 0.72 * (y - 122);
  }
  if (value === 2) {
    if (x > 92 && (y < 12 || (y >= 71 && y < 83))) return false;
    if (y < 34 && y > 13 && Math.abs(x - 31 - (y - 13) * 0.52) < (y - 13) * 0.13) return false;
    if (y >= 34 && y < 48 && x < 61) return false;
    if (y >= 48 && y < 60 && x < 12) return false;
    if (y >= 83 && y < 98 && x >= 42) return false;
    if (x > 94 && Math.abs(y - 39) < (x - 94) * 0.4) return false;
    return x > 14 || Math.abs(y + x * 0.34 - 121) > (14 - x) * 0.22;
  }
  if (value === 3) {
    if ((y < 13 || y >= 120) && x > 90) return false;
    if (((y >= 35 && y < 49) || (y >= 84 && y < 98)) && x < 57) return false;
    if (x > 72 && Math.abs(y - 36) < (x - 72) * 0.15) return false;
    if (x > 94 && Math.abs(y - 66) < 2.8) return false;
    if (y >= 49 && y < 60 && Math.abs(x - 22) < (60 - y) * 0.53) return false;
    return y < 116 || Math.abs(x - 19) > (y - 116) * 0.21;
  }
  return false;
}

export function finishInk(x: number, y: number) {
  if (x < 112) {
    if (x < 16 && (y < 16 || y >= 116)) return false;
    if (y >= 34 && y < 97 && x >= 42 && (y < 72 || x < 77)) return false;
    if (x >= 9 && x < 42 && Math.abs(y - 45) < (x - 9) * 0.12) return false;
    if (x >= 77 && x < 101 && Math.abs(y - 93) < (101 - x) * 0.14) return false;
    return y <= 126 || x < 73 || x > 73 + (y - 126) * 1.8;
  }
  if (x < 120) return false;
  if ((x < 136 || x >= 226) && (y < 16 || y >= 116)) return false;
  if (x >= 161 && x < 200 && y >= 35 && y < 98) return false;
  if (y < 14 && Math.abs(x - 175) < (14 - y) * 0.33) return false;
  if (y < 8 && Math.abs(x - 204) < (8 - y) * 1.55) return false;
  if (x >= 200 && x < 233 && Math.abs(y - 89) < (233 - x) * 0.14) return false;
  return x < 235 || Math.abs(y - 65) > (x - 235) * 0.45;
}

// 星核与全屏闪光分开。f300、301 仍能看见原来的棋盘，f325 后远端光线快速消退。
export function exposureAt(f: number) {
  return {
    wash: lerpKeys([[301, 0], [302, .16], [303, .68], [305, .9], [309, 1], [322, 1], [325, .85], [327, .32], [328, 0]], f),
    tail: lerpKeys([[321, 1], [323, .84], [324, .67], [325, .48], [326, .36], [327, .22], [328, 0]], f),
    lift: lerpKeys([[299, 0], [300, 4], [301, 6], [302, 5], [303, 0]], f),
  };
}
