// C242 等级徽记的节奏和排布（docs/templates/evolving-crest.md）。按参考片 133 的帧号逐帧量（60 fps，570 帧）：
// 尖顶朝上的六边形徽记（外接半径 257 像素 / 1080，画面正中）第 11 帧起从中心弹出，第 24 帧过头到 1.32 倍，来回弹两下，第 58 帧落定；
// 外圈的品红进度条从顶点起顺时针走，第 25 帧起、第 318 帧走满；第 316–334 帧旧的等级数字碎成像素散掉，
// 第 335 帧起新数字一位一位弹出来（每位晚 2.5 帧）；同时整块往下沉 16 像素，第 438 帧回到原处。
// 第 499 帧起先胀到 1.14 倍，第 531 帧起缩回中心，第 551 帧没了。
// 量法：每帧和第 0 帧做差求包围盒，缩放取包围盒高 ÷ 504；进度条沿外圈取 720 个点找品红，算填满的比例；位置按行列像素段量。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 10.5, inEnd: 58, outStart: 499, outEnd: 551 };

/** 六边形（设计单位，原点在徽记中心）：外缘、进度条中线的边心距和进度条宽 */
export const OUTER_APOTHEM = 223;
export const RING_APOTHEM = 195;
export const RING_WIDTH = 14;
/** 外缘那一圈深色描边宽 */
export const EDGE_WIDTH = 5;
/** “LEVEL”：一个字体像素 2.9，中心在徽记中心上 74 */
export const LABEL_PX = 2.9;
export const LABEL_Y = 74;
/** 等级数字：一个字体像素 13.3，中心在徽记中心上 2 */
export const DIGIT_PX = 13.3;
export const DIGIT_Y = 2;
/** 顶上的小图标：边长 52，中心在徽记中心上 212 */
export const ICON_SIZE = 52;
export const ICON_Y = 212;

/** 整体缩放 */
const SCALE_KEYS: Keys = [
  [10.5, 0], [11, 0.03], [12, 0.063], [13, 0.08], [14, 0.127], [15, 0.159], [16, 0.222], [17, 0.317], [18, 0.429], [19, 0.651],
  [20, 0.921], [21, 1.063], [22, 1.19], [23, 1.254], [24, 1.317], [25, 1.317], [26, 1.302], [27, 1.254], [28, 1.19], [29, 1.127],
  [30, 1.048], [31, 1], [32, 0.937], [33, 0.905], [34, 0.889], [35, 0.873], [36, 0.889], [37, 0.905], [38, 0.937], [39, 0.968],
  [40, 0.968], [41, 1], [42, 1.032], [49, 1.032], [50, 1], [53, 1], [54, 0.984], [57, 0.984], [58, 1],
  [499, 1], [500, 1.016], [501, 1.032], [505, 1.063], [506, 1.079], [507, 1.095], [508, 1.127], [511, 1.143], [515, 1.127],
  [520, 1.127], [522, 1.095], [525, 1.079], [526, 1.063], [528, 1.048], [529, 1.032], [530, 1.016], [531, 1], [532, 0.984],
  [533, 0.968], [534, 0.937], [535, 0.905], [536, 0.905], [537, 0.873], [538, 0.841], [539, 0.794], [540, 0.746], [541, 0.714],
  [542, 0.651], [543, 0.603], [544, 0.54], [545, 0.46], [546, 0.365], [547, 0.238], [548, 0.143], [549, 0.048], [550, 0.016],
  [551, 0],
];
/** 进度条走了多少（0–1，从顶点起顺时针） */
const FILL_KEYS: Keys = [
  [25, 0], [30, 0.016], [40, 0.04], [50, 0.085], [60, 0.12], [70, 0.15], [80, 0.2], [90, 0.23], [100, 0.26], [110, 0.295],
  [120, 0.34], [130, 0.37], [140, 0.4], [150, 0.435], [160, 0.46], [170, 0.49], [180, 0.535], [190, 0.565], [200, 0.605],
  [210, 0.645], [220, 0.69], [230, 0.72], [240, 0.75], [250, 0.79], [260, 0.82], [270, 0.855], [280, 0.895], [290, 0.925],
  [300, 0.955], [310, 0.99], [318, 1],
];
/** 升级时往下沉（像素，向下为正） */
const SINK_KEYS: Keys = [[310, 0], [314, 8], [336, 16], [349, 12], [430, 8], [438, 0]];
/** 旧数字碎掉的时段、新数字第一位弹出的帧和每位的间隔 */
export const SHATTER_FROM = 316;
export const SHATTER_TO = 334;
export const POP_FROM = 335;
export const POP_STEP = 2.5;
/** 新数字每一位的弹出（本位开始后的帧数 → 缩放） */
const POP_KEYS: Keys = [[0, 0], [2, 1.6], [5, 1.25], [9, 1]];

export interface CrestPose {
  visible: boolean;
  scale: number;
  /** 徽记中心的 y（设计单位，+y 向上） */
  y: number;
  /** 进度条比例 */
  fill: number;
  /** 参考片帧号（给数字的碎裂和弹出用） */
  frame: number;
}

export function poseAt(t: number, win: Windows): CrestPose {
  const hidden: CrestPose = { visible: false, scale: 0, y: 0, fill: 0, frame: 0 };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  const scale = lerpKeys(SCALE_KEYS, f);
  return { visible: scale > 0, scale, y: -lerpKeys(SINK_KEYS, f), fill: lerpKeys(FILL_KEYS, f), frame: f };
}

/** 新数字第 i 位（从左数）在参考片帧号 f 时的缩放 */
export const popScale = (i: number, f: number): number => (f < POP_FROM + i * POP_STEP ? 0 : lerpKeys(POP_KEYS, f - POP_FROM - i * POP_STEP));

/** 旧数字的一格墨（按哈希 h ∈ [0,1) 定的）在帧号 f 时还在不在、往外飘了多远（像素） */
export function shardAt(h: number, f: number): { on: boolean; drift: number } {
  if (f < SHATTER_FROM) return { on: true, drift: 0 };
  const gone = SHATTER_FROM + 2 + h * (SHATTER_TO - SHATTER_FROM - 2);
  return { on: f < gone, drift: (f - SHATTER_FROM) * 3 };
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
