import { lerpKeys } from '../../_lib/src/ref-track';

// C305 器物验造单：按参考片 234（60 fps、447 帧）的帧号量。坐标是 1920×1080 的像素，原点在画面中心、y 向下。
export const SEG = { inStart: 1, inEnd: 60, outStart: 420, outEnd: 446 };

/** 太阳（白色圆）和橙色圆窗的圆心 */
export const SUN = { x: 393, y: 0 };

/** 太阳半径：第 1 帧从一点长出，第 11 帧半径 273；收尾第 440 帧后缩回一点 */
export function sunAt(f: number) {
  // 圆窗展开后有一圈白光溢出。第 30 帧距圆心下方 5 像素，白芯跨 x=360–542。
  return 3 * lerpKeys([
    [0, 0], [1, 8], [2, 11.8], [3, 16.3], [4, 22.5], [5, 29.5], [6, 38.4],
    [7, 49.4], [8, 62.4], [9, 78.1], [10, 94.5], [11, 91], [12, 95.5], [440, 95.5],
    [441, 91], [442, 75], [443, 46], [444, 31.5], [445, 19], [446, 10], [447, 0],
  ], f);
}

/** 橙色圆窗半径（圆窗里是背景、面板和物品）：第 12 帧从太阳边上张开，第 60 帧盖满画面；收尾第 422 帧起收回 */
export function irisAt(f: number) {
  return 3 * lerpKeys([
    [11, 0], [11.5, 128], [12, 139], [14, 183], [15, 204], [16, 224], [17, 243], [18, 259],
    [19, 274], [20, 288], [22, 313], [24, 334], [26, 353], [28, 369], [30, 383], [32, 396],
    [34, 407], [36, 418], [38, 427], [40, 435], [42, 443], [44, 450], [50, 471], [56, 488], [60, 505],
    [414, 505], [418, 475], [420, 465], [421, 460], [422, 454], [423, 448], [424, 442],
    [425, 435], [426, 427], [427, 419], [428, 410], [429, 399], [430, 388], [431, 376],
    [432, 362], [433, 346], [434, 329], [435, 308], [436, 284], [437, 258], [438, 228],
    [439, 191], [440, 151], [441, 105], [442, 72], [443, 0],
  ], f);
}

// ---- 物品：从右上斜着落下来，第 60 帧后慢慢起伏、转动 ----
/** 物品护手（红色那段）的中心，参考片 640×360 里逐帧量的红色像素重心换到 1920×1080 */
const GUARD: [number, number, number][] = [
  [12, 545, 25], [14, 536, 43], [18, 520, 36], [22, 493, 49], [26, 469, 64], [30, 448, 76], [34, 432, 85], [38, 416, 99], [42, 403, 108],
  [46, 391, 117], [50, 380, 127], [54, 372, 139], [58, 363, 152], [60, 358, 160], [70, 345, 182], [80, 337, 196], [100, 333, 196],
  [120, 337, 184], [140, 342, 174], [160, 344, 173], [180, 344, 184], [200, 342, 198], [220, 338, 204], [240, 336, 195], [260, 334, 188],
  [280, 333, 184], [300, 338, 180], [320, 340, 187], [340, 343, 194], [360, 342, 190], [380, 343, 185], [400, 341, 183], [420, 338, 190], [447, 335, 199],
];
export function guardAt(f: number) {
  return {
    x: 3 * lerpKeys(GUARD.map(([k, x]) => [k, x]), f) - 960,
    y: 3 * lerpKeys(GUARD.map(([k, , y]) => [k, y]), f) - 540,
  };
}
/** 物品长轴偏离竖直的角度（度，顺时针为正）：落下时刀尖朝右下，第 60 帧转到朝右略向上，之后轻轻摆 */
export function tiltAt(f: number) {
  return lerpKeys([[12, 128], [20, 120], [30, 106], [40, 94], [50, 86], [60, 81], [140, 79], [220, 82], [300, 79], [380, 82], [447, 80]], f);
}
/** 绕长轴转的宽度倍数（1 是正面）：参考片红色像素数在 1400–2200 之间起伏，周期约 160 帧 */
export function widthAt(f: number) {
  return 0.86 + 0.14 * Math.cos(((f - 300) / 160) * 2 * Math.PI);
}
/** 一个图标边长多少像素：按实拍全长 320 和目标 300 换算，保留原版刀柄 */
export const ITEM_UNIT = 640;
/** 护手到图标中心沿长轴的距离（图标边长） */
export const GUARD_OFFSET = 0.45;

// 红色装饰的重心高于刀刃，原版剑的长轴必须锚定刀刃。偏移使用 640 × 360 的像素。
export function bladeAt(f: number) {
  const g = guardAt(f);
  const tilt = tiltAt(f);
  const r = tilt * Math.PI / 180;
  const drop = lerpKeys([[12, 22], [22, 37], [33, 47], [55, 45], [70, 43], [100, 42],
    [159, 49], [220, 42], [250, 45], [315, 39], [380, 36], [420, 43]], f);
  return {
    x: g.x + Math.sin(r) * GUARD_OFFSET * ITEM_UNIT + 3 * lerpKeys([[12, 0], [33, 17], [70, 23]], f),
    y: g.y - Math.cos(r) * GUARD_OFFSET * ITEM_UNIT + 3 * drop,
    tilt, width: widthAt(f) * .77,
  };
}

// f11 橙晕已过白芯，面板与物品的圆形裁切从下一帧才开始。
export function haloAt(f: number) {
  return f < 11.5 ? 3 * lerpKeys([[10, 0], [10.5, 106], [11, 117], [11.5, 128]], f) : irisAt(f);
}

// ---- 左边两块面板（参考片第 70 帧量）----
export const HEAD = { x: -822, y: -392, w: 417, h: 202 };
export const BODY = { x: -822, y: -145, w: 498, h: 520 };
/** 白方块沿页头的上下边、正文的左右边往返，一个来回约 119 帧，与换页无关。 */
export const CORNER = 18;
export function cornerAt(f: number) {
  const phase = ((f - 59.6) % 119 + 119) % 119;
  const u = phase < 59.5 ? phase : 119 - phase;
  return lerpKeys([[0, 0], [5, 0.004], [10, 0.018], [15, 0.052], [20, 0.12], [25, 0.26], [28, 0.4], [29.75, 0.5],
    [31.5, 0.6], [34.5, 0.74], [39.5, 0.88], [44.5, 0.948], [49.5, 0.982], [54.5, 0.996], [59.5, 1]], u);
}

/** 首字在圆窗扫到前已到原大，后续字依次从中心放大。 */
export function headingScaleAt(f: number, i: number) {
  if (i === 0) return 1;
  return lerpKeys([[25, 0], [26, 0.24], [30, 0.48], [36, 0.65], [42, 0.78], [54, 0.93], [70, 1]], f - 3 * (i - 1));
}

// ---- 第一页：武器属性 ----
/** 圆窗扫过时按英文默认字串的字素数计进度，含空格。第 36 帧末行露出 Def。 */
const STAT_KEYS = [
  [[13, 0], [26, 15.4], [30, 17.7], [36, 20.3]],
  [[18, 0], [30, 7.8], [36, 9.6], [42, 12.2]],
  [[19, 0], [30, 8.2], [36, 10.4], [42, 12.6], [55, 19.2]],
  [[30, 0], [36, 3.1], [42, 4.7], [55, 9.1], [70, 13.6]],
] as const;
export function statTypeAt(f: number, i: number) {
  if (i < 0) return Math.max(0, (f - 9) * 0.83);
  const keys = STAT_KEYS[i]!;
  // 末字出现后继续展开笔画，长标签在翻页前显示完整。
  return lerpKeys(keys, f) + Math.max(0, f - keys[keys.length - 1]![0]) * 0.62 + Math.max(0, f - 70) * 7;
}
/** 第 70 帧按统一标尺读数，此后白条随第一页上滑继续增长，最多到内框右缘。 */
export function statBarAt(f: number, i: number, score: number) {
  const start = [10.5, 21.8, 31.3, 44.2][i]!;
  const progress = Math.max(0, (f - start) / (70 - start));
  return Math.min(BODY.w - 40, 3.24 * Math.min(100, Math.max(0, score)) * progress);
}
/** 第一页的说明段逐字解码（乱码升回本行落定）：第 21 帧起，每帧 10 个字（参考片第 26、30、36、41 帧前四行依次落定） */
export function loreTypeAt(f: number) {
  return Math.max(0, (f - 21) * 10);
}
/** 第一页说明末行底沿从 y=883 移到 y=407，随后完全裁掉。 */
export function page1ShiftAt(f: number) {
  return lerpKeys([[76, 0], [80, 4], [82, 12], [84, 27], [86, 52], [88, 96], [89, 135], [90, 191], [91, 268], [92, 333],
    [94, 382], [96, 434], [98, 466], [100, 489], [104, 515], [108, 530]], f);
}

// ---- 第二页：三段能力说明和四个图标 ----
/** 首次出现白色字迹分别在 f109、158、208。 */
export const ABILITY_START = [108, 157, 207];
export const ABILITY_RATE = [1.17, 1.38, 1.34];
export function abilityTypeAt(f: number, i: number) {
  return Math.max(0, (f - ABILITY_START[i]!) * ABILITY_RATE[i]!);
}
/** 四个图标连同底格从中心弹出。 */
export const ICON_START = [114, 144, 183, 226];
export function iconPopAt(f: number, frame: number, start: number) {
  return frame + 1e-6 < start ? 0 : lerpKeys([[0, 0.16], [2, 0.75], [4, 1.1], [7, 1]], f - start);
}
/** 以图标底边 y=892、配方第一行上边 y=451 为锚点，两页保持 76 像素间隔。 */
export function page2ShiftAt(f: number) {
  return lerpKeys([[272, 0], [288, 4], [300, 14], [306, 24], [312, 36], [318, 52], [324, 73], [330, 101], [336, 139], [340, 171],
    [342, 192], [344, 215], [346, 242], [348, 273], [350, 311], [352, 353], [354, 397], [356, 434], [358, 463], [360, 483],
    [362, 497], [364, 506], [366, 512], [369, 517]], f);
}
export function page3OffsetAt(f: number) {
  return 517 - page2ShiftAt(f);
}

// ---- 第三页：带编号的九格配方 ----
export const SLOT_START = [339, 342, 345, 348, 351, 354, 358, 362, 366];
export function slotPopAt(f: number, frame: number, start: number) {
  return frame + 1e-6 < start ? 0 : lerpKeys([[0, 0.26], [1, 0.68], [2, 1.07], [3, 1.12], [6, 1]], f - start);
}
export const GRID = { x: -568, y: 119, pitch: 141, slot: 134, item: 108 };

/** 声音：读数提示独立于白条进度；第二页、配方格出现时各一次 */
export const CUES = { open: 12, seal: 56, page: 102, recipe: 330, close: 424 };

/** 星级：0–5，半颗按四舍五入到整颗（参考片是五个实心方块） */
export function ratingOf(v: number) {
  return Math.min(5, Math.max(0, Math.round(v)));
}
