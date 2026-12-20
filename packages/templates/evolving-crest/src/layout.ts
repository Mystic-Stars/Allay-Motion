// C242。60 fps，零基序号。保留片中徽记出现之前和缩没之后的空拍。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 58, outStart: 499, outEnd: 568 };

// 1920 × 1080 设计坐标；中心距按 640 × 360 片中两条竖边的中位数换算。
export const OUTER_APOTHEM = 217.8;
export const RING_APOTHEM = 192;
export const RING_WIDTH = 13.2;
export const EDGE_WIDTH = 4.5;
export const LABEL_PX = 3.15;
export const LABEL_Y = 75;
export const DIGIT_Y = 2;
export const ICON_SIZE = 63;
export const ICON_Y = 209;

const SCALE_KEYS: Keys = [
  [8, 0], [9, .009], [10, .021], [11, .034], [12, .048], [13, .077], [14, .111],
  [15, .158], [16, .219], [17, .305], [18, .427], [19, .629], [20, .91], [21, 1.047],
  [22, 1.176], [23, 1.265], [24, 1.317], [25, 1.322], [26, 1.301], [27, 1.255],
  [28, 1.191], [30, 1.052], [31, .99], [32, .939], [33, .906], [34, .885], [35, .882],
  [36, .891], [37, .908], [40, .983], [42, 1.023], [44, 1.042], [45, 1.043], [47, 1.034],
  [52, .992], [55, .984], [58, 1], [64, 1.006], [66, 1.006], [67, 1],
  [499, 1], [500, 1.015], [504, 1.044], [506, 1.076], [508, 1.125], [509, 1.136],
  [511, 1.143], [515, 1.136], [518, 1.127], [523, 1.097], [525, 1.08], [529, 1.032],
  [532, .983], [534, .942], [536, .891], [538, .83], [540, .754], [542, .657], [543, .597],
  [544, .528], [545, .447], [546, .351], [547, .236], [548, .123], [549, .041], [550, 0],
];

// 漂移与缩放独立。两竖边的中线和上、下顶点的中线，单位为参考画幅像素。
const CENTER_X: Keys = [
  [10, 320.5], [12, 320.5], [17, 319.8], [36, 318.82], [63, 318.22], [105, 318.4],
  [124, 318.12], [139, 318.69], [164, 321.34], [178, 321.95], [193, 321.3], [206, 319.69],
  [217, 318.7], [232, 318.54], [249, 318.9], [276, 321.07], [283, 321.35], [293, 321.26],
  [317, 319.7], [329, 319.4], [342, 319.73], [348, 320.29], [370, 321.28], [401, 320.48],
  [436, 321.24], [456, 320.31], [471, 319.09], [481, 318.69], [497, 319.31], [519, 321.25],
  [531, 321.41], [549, 321],
];
const CENTER_Y: Keys = [
  [10, 179], [18, 178.67], [21, 178.03], [24, 178.62], [34, 178.09], [49, 178.16],
  [89, 181.83], [113, 181.55], [150, 182.51], [192, 180.15], [240, 181.3], [257, 180.82],
  [277, 179.05], [287, 178.94], [293, 179.21], [308, 181.13], [325, 183.93], [338, 185],
  [374, 184.02], [406, 184.84], [419, 183.67], [437, 181.06], [452, 180.17],
  [477, 181.13], [510, 180.6], [520, 180.96], [537, 180.7], [544, 180.4], [549, 180.5],
];

// 进度条约每三帧推进一格。过顶点时采样长度微变，末端藏在图标下。
const FILL_KEYS: Keys = [
  [25, 0], [30, .029], [42, .068], [66, .148], [102, .266], [126, .35],
  [150, .427], [162, .469], [168, .49], [171, .5], [174, .515], [186, .55],
  [210, .632], [222, .661], [246, .744], [270, .823], [294, .904], [306, .942], [318, 1],
];

export const SHATTER_FROM = 311;
export const SHATTER_TO = 334;
export const POP_FROM = 335;
export const POP_STEP = 2.5;
const POP_KEYS: Keys = [
  [0, 1.49], [2, 1.6], [5, 1.26], [10, .89], [15, .9], [17.5, 1], [20, 1], [25, 1],
];

export interface CrestPose {
  visible: boolean;
  scale: number;
  x: number;
  y: number;
  fill: number;
  frame: number;
}

export function poseAt(t: number, win: Windows): CrestPose {
  if (t <= win.in.start || t >= win.out.end) return { visible: false, scale: 0, x: 0, y: 0, fill: 0, frame: 0 };
  const frame = refFrameAt(t, win, SEG);
  const scale = lerpKeys(SCALE_KEYS, frame);
  const step = Math.floor((frame + .5) / 3) * 3;
  const x = (lerpKeys(CENTER_X, frame) - 320) * 3;
  const y = (180 - lerpKeys(CENTER_Y, frame)) * 3;
  return { visible: scale > 0, scale, x, y, fill: lerpKeys(FILL_KEYS, step), frame };
}

/** 第一次入场和升级共用纵向弹跳，横向占位始终不变。原片在五帧一拍的格点换姿态。 */
export function popScale(i: number, f: number): number {
  const age = f - POP_FROM - i * POP_STEP;
  return age < 0 ? 0 : lerpKeys(POP_KEYS, age);
}

export function digitStretch(i: number, frame: number, initial: boolean): number {
  const beat = 5 * Math.floor((frame + .5) / 5) - (initial ? 20 : POP_FROM);
  if (initial && beat === -5 && i === 0) return .7;
  if (beat < 0) return 0;
  const age = beat - i * POP_STEP;
  if (age === -5) return .28;
  if (age === -2.5) return initial && beat === 0 ? 1.18 : .69;
  return popScale(i, beat + POP_FROM);
}

/** 以成组的短缺口逐次剥离，碎片停留在原来的笔画附近。 */
export function shardAt(h: number, f: number): { on: boolean; drift: number } {
  const frame = Math.floor(f + .5);
  if (frame < SHATTER_FROM) return { on: true, drift: 0 };
  const remaining = frame < 316 ? .56 : frame < 319 ? .43 : frame < 321 ? .36
    : frame < 324 ? .21 : frame < 326 ? .1 : frame < 331 ? .06 : frame < SHATTER_TO ? .08 : 0;
  return { on: h < remaining, drift: Math.floor((frame - SHATTER_FROM) / 5) * 1.5 };
}

/** 统一以七段数码管的上、右上、右下、下、左下、左上、中段描述可编辑的数字。 */
export function segmentInk(digit: number, x: number, y: number): boolean {
  if (digit === 1) return x >= 2 || (y >= 1 && y < 3);
  const bits = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][digit] ?? 0;
  const bar = (y < 2 && (bits & 1)) || (y >= 8 && (bits & 8)) || (y >= 4 && y < 6 && (bits & 64));
  const side = (x < 3 && (bits & (y < 5 ? 32 : 16))) || (x >= 4 && (bits & (y < 5 ? 2 : 4)));
  return !!(bar || side);
}

/** 尖顶朝上的六边形上，从顶点起顺时针走过 u（0–1）的那一点；apothem 是边心距 */
export function hexPoint(u: number, apothem: number): [number, number] {
  const r = apothem / Math.cos(Math.PI / 6);
  const s = Math.min(6, Math.max(0, u * 6));
  const k = Math.min(5, Math.floor(s));
  const g = s - k;
  const a0 = Math.PI / 2 - (k * Math.PI) / 3;
  const a1 = a0 - Math.PI / 3;
  return [r * (Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * g), r * (Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * g)];
}

/** 从 0 走到 p 的折线断点：0、经过的各个顶点、p */
export function hexBreaks(p: number): number[] {
  const out = [0];
  for (let k = 1; k < 6 && k / 6 < p; k++) out.push(k / 6);
  if (p > 0) out.push(Math.min(1, p));
  return out;
}
