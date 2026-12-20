import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 70, outStart: 280, outEnd: 358 };
export const COLUMN = '010010010';

export function patternOf(pattern: string) {
  return /^[01]{1,9}$/.test(pattern) ? pattern.padEnd(9, '0') : '110110000';
}

export function benchPlan(pattern: string) {
  const grid = patternOf(pattern);
  const occupied = [6, 7, 8, 3, 4, 5, 0, 1, 2].filter((i) => grid[i] === '1');
  return occupied.map((slot, index) => {
    const start = grid === COLUMN ? [70, 81, 88][index]! : 70 + index * 8;
    // 放料声：参考片音轨的峰在第 72、84、94 帧（比画面晚 2–6 帧）；别的图样按画面晚 2 帧
    const cue = grid === COLUMN ? [72, 84, 94][index]! : start + 2;
    const key = grid !== COLUMN ? 'part' : slot === 7 ? 'handle' : slot === 4 ? 'core' : 'part';
    return { slot, key, start, cue, count: key === 'handle' ? 16 : 1 };
  });
}

/** 其余声音（参考片音轨的峰）：升起、按下按钮、成品出现、落下 */
/** 成品从这一帧开始弹出（参考片 670） */
export const RESULT_FROM = 158;
export const CUES = { enter: 32, press: 149, result: 162, exit: 319 };

// 参考片 670 的按钮底色从暗灰渐亮，按下的最后五帧再退回浅灰。按显示色插值。
export function buttonColor(f: number) {
  const r = lerpKeys([[74, 53], [80, 43], [88, 20], [94, 0], [152, 0], [157, 110]], f);
  const g = lerpKeys([[74, 53], [80, 81], [84, 105], [88, 129], [94, 167], [100, 184], [112, 218], [115, 221], [152, 221], [157, 110]], f);
  const b = lerpKeys([[80, 53], [94, 45], [115, 59], [152, 59], [157, 110]], f);
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

// 成品露面前先有白点，随后扩成浅灰背光。半径按成品槽内的实际直径量取。
export function resultLight(f: number) {
  return {
    radius: lerpKeys([[149, 0], [150, .5], [154, 2.7], [157, 6.8], [160, 13.5], [163, 20], [165, 23.5], [170, 28]], f),
    alpha: lerpKeys([[149, 0], [150, .46], [154, .44], [157, .4], [160, .33], [163, .23], [165, .17], [170, 0]], f),
  };
}

export function benchAt(f: number, frame: number) {
  // 以版头上边缘定位，避免把被画框截掉的部分算入中心漂移。
  const top = lerpKeys([
    [26, 365], [27, 359], [29, 349], [31, 329], [32, 312], [33, 292], [34, 268], [35, 244], [36, 222],
    [37, 204], [38, 188], [40, 162], [42, 142], [45, 119], [48, 102], [52, 86], [56, 74], [60, 66],
    [64, 60], [68, 57], [71, 56], [76, 59], [80, 63], [84, 66], [92, 68], [100, 69.6], [128, 71],
    [150, 69], [180, 66], [200, 66], [240, 68], [280, 65], [290, 69], [295, 75], [300, 84], [305, 98],
    [310, 119], [315, 151], [317, 169], [319, 192], [321, 221], [323, 259], [325, 304], [327, 339], [329, 359], [330, 367],
  ], f);
  const scale = lerpKeys([[64, 426], [72, 419], [76, 410], [80, 396], [84, 387], [92, 380], [100, 377], [180, 378], [300, 377]], f) / 377;
  const x = lerpKeys([[27, 2], [72, 1], [100, -.35], [108, -.12], [135, .35], [180, -1], [240, 0], [280, 2], [325, 1]], f);
  // 格盘和成品槽一起推近，标题牌仍跟随外框。第 60 帧每格间距约 55，平时 44.5。
  const controls = lerpKeys([[35, 1], [40, 1.014], [45, 1.04], [52, 1.07], [60, 1.094], [64, 1.096], [68, 1.1], [70, 1.078], [74, 1.046], [80, 1.018], [92, 1]], f);
  // 退场时格盘比标题牌先往下走。第 319 帧两者上沿相差 72，静止时相差 55。
  const rise = lerpKeys([
    [35, 0], [45, 1.3], [52, 1.85], [60, 1.1], [64, .84], [68, .38], [74, .54], [80, .26], [92, 0],
    [280, 0], [290, -1], [300, -3], [310, -8], [315, -12], [319, -17], [325, -25],
  ], f);
  const button = lerpKeys([[145, 1], [150, 0.9], [156, 0.81], [157, 0.82], [162, 0.97], [168, 1]], f);
  const green = frame >= 78 - 1e-6 && frame < 157 - 1e-6;
  const result = frame < RESULT_FROM - 1e-6 ? 0 : lerpKeys([[RESULT_FROM, 0.06], [160, 0.24], [163, 0.59], [166, 0.86], [170, 0.99], [175, 1.05], [196, 1]], f);
  const arrow = lerpKeys([[32, 0], [36, 0.14], [38, 0.43], [44, 0.62], [50, 0.81], [55, 1]], f);
  return { x, top, scale, controls, rise, button, green, result, arrow, visible: frame >= 27 - 1e-6 && frame < 330 - 1e-6 };
}

/**
 * 标题第 i 个（不算空格）字的大小。参考片 670 第 36–43 帧：字在最终位置上由小变大，从左到右一个接一个，
 * 前面的字挨得紧、后面的字渐渐拉开：第 37 帧 CUS 已长全，第 38 帧 O、第 39 帧 M 长全，第 41 帧 TE 接近原大，
 * 第 43 帧最后的 T 仍略小。主控同帧复验（深色最右沿，640 宽）：第 36 帧还没有字，第 37–43 帧是 298、326、357、371、383、384、387，
 * 比上一版（第 36 帧就露字、第 39–41 帧落后 10–16 像素）前面更晚、后面更快。按标题条对齐后量（640 宽）：第 37 帧 CUS 长全（右沿 285），
 * 第 38 帧到 M（326），第 39 帧第二个 T 长到一半（356），第 40 帧 T 长全、E 露头（371），第 41 帧最后的 T 已经露出，第 43 帧它仍略小，第 44 帧全部长好。
 * 后面的字早早露头、慢慢长全（字从中心长大，右沿要长到一定大小才到位）。第 i 个字从 LETTER_START[i] 帧起用 LETTER_DUR[i] 帧长全
 */
const LETTER_START = [36, 35.7, 35.85, 36.4, 36.56, 36.59, 36.94, 37.33, 37.67, 38.2];
const LETTER_DUR = [0.9, 1.25, 1.15, 1.65, 2.04, 2.48, 3, 3.35, 3.7, 5.3];
export function letterAt(f: number, i: number) {
  const n = LETTER_START.length;
  const start = i < n ? LETTER_START[i]! : LETTER_START[n - 1]! + 0.5 * (i - n + 1);
  const dur = i < n ? LETTER_DUR[i]! : LETTER_DUR[n - 1]!;
  const k = Math.min(1, Math.max(0, (f - start) / dur));
  return k * k * (3 - 2 * k);
}

// 标准工单各格按放料后的帧数计时。顶格从 f88 露点到 f108 达峰，f130 收稳。
// 底格和中格按轮廓宽度扣除格盘自身的推近，顶格按有色面积的平方根估计边长。
const GROWTH = {
  top: [[0, .04], [1, .065], [3, .15], [4, .245], [6, .44], [8, .705], [9, .81], [12, 1],
    [15, 1.082], [18, 1.119], [20, 1.142], [22, 1.117], [27, 1.078], [32, 1.02], [37, 1.005], [42, 1]],
  middle: [[0, .05], [1, .14], [3, .42], [6, .79], [9, 1.04], [13, 1.16], [18, 1.19], [27, 1.08], [34, 1]],
  bottom: [[0, .07], [1, .29], [3, .64], [5, .89], [8, 1.16], [12, 1.24], [17, 1.25], [24, 1.13], [30, 1.02], [38, 1]],
  other: [[0, .07], [2, .45], [5, .83], [9, 1.04], [15, 1.1], [24, 1]],
} as const;

export function ingredientTrack(pattern: string, slot: number): keyof typeof GROWTH {
  if (patternOf(pattern) !== COLUMN) return 'other';
  return slot === 1 ? 'top' : slot === 4 ? 'middle' : 'bottom';
}

// 第 80 帧中格仍无物品，灰色背光已扩到直径约 18。顶格背光和物品之间的间隔更短。
export function insertAt(f: number, frame: number, start: number, track: keyof typeof GROWTH = 'other') {
  const age = f - start;
  const light = age - (track === 'top' ? 4 : 0);
  return {
    scale: frame < start - 1e-6 ? 0 : lerpKeys(GROWTH[track], age),
    radius: lerpKeys([[-9.5, 0], [-8, 1.35], [-6, 2.8], [-5, 3.6], [-4, 4.6], [-3, 5.8], [-2, 7.2], [-1, 8.9], [0, 9.8], [3, 13.6], [6, 16], [10, 18.5], [16, 20]], light),
    // 灰底 139 上叠白光，按线性混色换算。中格第 76、80、81 帧的目标灰度为 192、180、178。
    flash: Math.max(0, lerpKeys([[-10, 0], [-9, .38], [-5, .363], [-3, .33], [-1, .267], [0, .252], [4, .159], [9, .094], [15, 0]], light)),
  };
}

// 标题升起时比静止字面更虚。只扩展快速入场的位移采样，不动字的生长和放料时刻。
export function benchSample(f: number, frame: number, blur: boolean) {
  const spread = blur ? lerpKeys([[33, 0], [37, .49], [38, .33], [40, .52], [41, .46], [42, .2], [44, .06], [49, 0]], frame) : 0;
  return f + (f - frame) * spread;
}

// 箭杆从第 200 帧的 x=326 开始，箭头占后半段。每组为局部 x、y、宽、高。
export const ARROW_RECTS = [
  [-16, -6, 16, 12], [0, -14, 4, 28], [4, -10, 4, 20], [8, -6, 4, 12], [12, -2, 4, 4],
] as const;

// 尺寸补偿只用于实拍过的默认物品，不改变自选物品和其他配方的原点。
export function pieceFit(track: ReturnType<typeof ingredientTrack> | 'result', id: string) {
  if (track === 'top' && id === 'minecraft:diamond') return { size: 38, x: 0, y: -1.25, glint: false };
  if (track === 'middle' && id === 'minecraft:nether_star') return { size: 43, x: 2, y: 1.2, glint: true };
  if (track === 'bottom' && id === 'minecraft:stick') return { size: 36.5, x: 0, y: -1.3, glint: true };
  if (track === 'result' && id === 'minecraft:packed_ice') return { size: 35, x: .3, y: -1.5, glint: false };
  return { size: track === 'result' ? 38 : 35, x: 0, y: 0, glint: false };
}
