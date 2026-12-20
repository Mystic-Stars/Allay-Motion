import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 190。起止各预留 1 帧，两端均纳入输出。
export const SEG = { inStart: 1, inEnd: 55, outStart: 362, outEnd: 372 };
export const CUES = [16] as const;

export function lineWidth(measured: number, target: number, nominal: number) {
  return Math.min(540, target * measured / Math.max(1, nominal));
}

// 边框从上边中段顺时针行进，末端沿顶边滑动。距离以 351 × 105 的外周长计。
const head = [
  [3, 208], [5, 214], [7, 222], [9, 234], [11, 248], [13, 268], [15, 296],
  [16, 312], [17, 330], [18, 358], [19, 390], [20, 427], [21, 469],
  [22, 505], [23, 539], [24, 577], [25, 619], [26, 667], [27, 723],
  [28, 791], [29, 873], [30, 980], [31, 1055], [32, 1112], [33, 1155],
  [34, 1186], [35, 1208], [36, 1226], [37, 1238], [38, 1248], [39, 1256], [41, 1263],
] as const;
const tail = [
  [3, 202], [7, 206], [11, 212], [14, 222], [16, 232], [18, 248], [20, 274],
  [21, 290], [23, 312], [25, 324], [28, 336], [30, 340], [34, 346], [40, 351],
] as const;
const top = [
  [3, 35.5], [8, 35], [12, 34], [15, 33], [18, 31], [21, 28], [25, 22.5],
  [28, 19.3], [31, 17.5], [35, 16], [40, 14.6], [45, 13.5], [52, 12.6], [55, 12.4],
] as const;
const panelEdge = [
  [3, 24], [6, 34], [8, 46], [10, 64], [11, 78], [12, 96], [13, 121],
  [14, 152], [15, 185], [16, 215], [17, 238], [18, 256], [19, 271], [20, 283],
  [21, 294], [23, 310], [25, 322], [27, 331], [29, 338], [31, 344], [33, 348],
  [35, 351], [38, 354], [41, 355],
] as const;

export function sample(f: number) {
  const y = lerpKeys(top, f);
  const inset = lerpKeys([[3, 9], [13, 9], [14, 8.5], [21, 8], [23, 7]], f);
  const fade = Math.min(1, Math.max(0, (373 - f) / 11));
  return {
    y, inset, fade,
    visible: f >= 3 - 1e-8 && f < 373,
    head: lerpKeys(head, f),
    tail: lerpKeys(tail, f),
    panel: (lerpKeys(panelEdge, f) - 10 - inset) / 338,
  };
}

export function character(f: number, row: number, position: number) {
  const start = [17, 21, 32][row]! + position * [4.2, 10.6, 4.3][row]!;
  const age = f - start;
  const scale = lerpKeys([
    [-1, 0], [0, .28], [1, .4], [3, .71], [5, .93], [7, 1.08], [9, 1.06], [13, 1],
  ], age);
  const lift = lerpKeys([[-1, 15], [0, 12], [2, 4], [4, 0], [6, -3], [9, -1.7], [14, 0]], age);
  return { scale, lift };
}

/** 直线与当前路径的交集，把参考长度等比例映射到本次排版。 */
export function strokeAt(a: number, b: number, length: number) {
  const start = Math.min(length, Math.max(0, a));
  const end = Math.min(length, Math.max(0, b));
  return { start: start / length, size: (end - start) / length };
}

// 参考坐标为 640 × 360。游戏字体的单字宽度含字后间隔，空格按实拍单独收紧。
export function lineMetrics(row: number, measured: number) {
  const width = lineWidth(measured, [319, 319, 317][row] ?? 319, 154);
  return { width, unit: width / Math.max(1, measured), center: [37, 63.8, 90.5][row] ?? 37 };
}

export function panelMetrics(span: number, keywordOnly: boolean) {
  return {
    width: Math.max(0, span) + 31,
    height: keywordOnly ? 34 : 104.6,
    insetY: 7.1,
    bodyHeight: keywordOnly ? 19.5 : 90.1,
  };
}
