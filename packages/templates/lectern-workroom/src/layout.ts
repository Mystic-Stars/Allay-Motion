import { lerpKeys } from '../../_lib/src/ref-track';

// C185 附能书房：按参考片 116（1920×1080、60 fps、298 帧）的帧号量，坐标是 1080p 的像素，原点在画面中心、y 向下。
// 界面照原版附魔台：一个界面像素 U = 8.93（参考片的界面缩放，第 130 帧量三行报价的总高、总宽）。导出的第 n 帧就是参考片的第 n 帧。
export const SEG = { inStart: 1, inEnd: 35, outStart: 276, outEnd: 296 };
export const U = 8.93;

/** 原版附魔台界面左上角（界面坐标 0, 0）在这里的位置：第 130 帧量三行报价的左上角 (679, 334)，按原版放在 (60, 14) 反推 */
export const ORIGIN = { x: 679 - 960 - 60 * U, y: 334 - 540 - 14 * U };
export const gx = (u: number) => ORIGIN.x + u * U;
export const gy = (v: number) => ORIGIN.y + v * U;

/** 三行报价：原版放在 (60, 14 + 19i)，每行 108 × 19；外面一圈底图取原版界面图的 (59, 13, 110, 59) */
export const ROWS = { u: 60, v: 14, w: 108, h: 19 };
export const PANEL = { u: 59, v: 13, w: 110, h: 59 };
export const rowTop = (i: number) => gy(ROWS.v + ROWS.h * i);
/** 符文：行内 (20, 2)，原版的 alt 字体、#685E4A；等级要求：右边在行内 106、上边在行内 10.7，绿字 #80FF20 带投影（参考片第 130 帧量，字比界面像素小） */
export const RUNE = { u: 20, v: 2.55, color: '#685E4A', disabled: '#342F25' };
export const LEVEL = { right: 106.35, v: 10.75, size: 7.4, color: '#80FF20', disabled: '#407F10' };

/** 两个格子（18 × 18 界面像素：左上深边、右下白边）：深边左上角，第 130 帧量 */
export const SLOTS = [
  { x: 268 - 960, y: 628 - 540 },
  { x: 447 - 960, y: 628 - 540 },
];
export const SLOT = 18 * U;
export const ITEM = 16 * U;
// 青金石两边各有两列留白，剑有一列。只调默认平面物品，方块保留物品栏投影。
export const iconSize = (id: string) => id === 'minecraft:lapis_lazuli' ? 20 * U : id === 'minecraft:diamond_sword' ? 16.8 * U : ITEM;
export const BADGE = { dx: 12, dy: 8 };
export const slotCenter = (i: number) => ({ x: SLOTS[i]!.x + 9 * U, y: SLOTS[i]!.y + 9 * U });

/** 标题“附魔台”（原版深灰 #404040、不带投影）：左边、字形上边、一个字体像素 10 */
export const TITLE = { x: 674.5 - 960, y: 193.5 - 540, size: 10, advance: .953, color: '#404040' };

/**
 * 书：原版附魔台界面里的那本书（BookModel），原样的变换（绕 z 转 180°、绕 x 转 20°、合着时的偏移、绕 y 从 −180° 转到 −90°），
 * 原版这一段用的是 y 朝上的三维投影。参考片第 130 帧在 640 宽下书封约 104×75，缩小后将打开的书向下移 1 个设计像素。
 */
export const BOOK = { x: -512.5, y: -65, px: 22.6, rise: 7 };
/** 书打开：原版每刻 +0.2，三帧一刻，第 83 帧起 13 帧打开 */
export const BOOK_OPEN = { from: 83, frames: 13 };
export function bookOpenAt(f: number) {
  return Math.min(1, Math.max(0, (f - BOOK_OPEN.from) / BOOK_OPEN.frames));
}
/** 翻页：放进东西后翻过一页（原版 flip 从 0 走到 0.5，两张翻页对调，又回到平放），第 86–104 帧 */
export function bookFlipAt(f: number) {
  const k = Math.min(1, Math.max(0, (f - 86) / 18));
  return 0.5 * k * k * (3 - 2 * k);
}
export { pageFlips } from '../../_lib/src/enchantment-book';

/** 背景连同界面从画面下面推上来（第 3–35 帧，参考片逐帧量背景上沿和标题上沿，越来越慢） */
export function enterOffsetAt(f: number) {
  return 3 * lerpKeys([
    [2.5, 360], [3, 357], [4, 346], [5, 329], [6, 302], [7, 265], [8, 226], [9, 193], [10, 165], [11, 142], [12, 123], [13, 108], [14, 94], [15, 82], [16, 72],
    [17, 62], [18, 54], [19, 47], [20, 41], [21, 35], [22, 30], [23, 26], [24, 22], [25, 18], [26, 15], [27, 12], [28, 10], [29, 8], [30, 6], [31, 4],
    [32, 3], [33, 2], [34, 1], [35, 0],
  ], f);
}
/** 退场：背景连同界面往右滑出（第 277–287 帧，参考片逐帧量背景左沿，先快后慢） */
export function exitOffsetAt(f: number) {
  return 3 * lerpKeys([
    [276.5, 0], [277, 1], [277.25, 3], [277.75, 17], [278, 27], [278.25, 42],
    [278.75, 98], [279, 140], [279.25, 187], [279.75, 285], [280, 329], [280.25, 367],
    [281, 443], [282, 513], [283, 560], [284, 594], [285, 617], [286, 634], [286.75, 643],
  ], f);
}

/** 停留中界面慢慢放大到 1.219 倍（第 130–230 帧，确认那一刻最快），中心在 (1, 2)：参考片逐帧量格子左沿和面板右沿 */
export const ZOOM_CENTER = { x: 1, y: 2 };
export function zoomAt(f: number) {
  return lerpKeys([
    [130, 1], [146, 1.003], [148, 1.004], [160, 1.013], [168, 1.024], [172, 1.032], [176, 1.042], [178, 1.053], [182, 1.07], [184, 1.079], [186, 1.099],
    [188, 1.123], [190, 1.153], [192, 1.17], [194, 1.18], [196, 1.188], [198, 1.194], [202, 1.203], [208, 1.212], [220, 1.218], [230, 1.219],
  ], f);
}

/** 弹进格子：从小长到 1.04 再回 1（参考片第 41–52 帧逐帧量青金石的宽度） */
export function popAt(f: number, frame: number, start: number) {
  return frame + 1e-6 < start ? 0 : lerpKeys([[0, 0.033], [1, 0.09], [2, 0.13], [3, 0.3], [4, 0.65], [5, 0.87], [6, 0.96], [7, 1], [8, 1.04], [11, 1.04], [12, 1.02], [13, 1.009], [14, 1]], f - start);
}
/** 青金石（材料余额）第 40 帧、要附魔的物品第 78 帧弹进来；三行报价第 83 帧出现 */
export const LAPIS_START = 40;
export const ITEM_START = 78;
export const OFFERS_FROM = 83;

/** 光标（界面坐标里的箭尖，跟着界面一起放大）：第 125 帧从下面进来，停在选中的那一行；第 224–250 帧往右下走掉 */
export const CURSOR_SHOW = { from: 125, to: 251 };
const CURSOR: [number, number, number][] = [
  [125, -23, 527], [126, -23, 479], [128, -23, 417], [130, -21, 370], [132, -22, 340],
  [134, -22, 314], [136, -23, 296], [138, -22, 277], [140, -18, 263], [142, -15, 252],
  [144, -13, 243], [146, -12, 237], [148, -11, 231], [150, -10, 227], [154, -9, 223],
  [172, -9, 223], [188, -6, 226], [208, -9, 222], [220, -9, 224], [224, -5, 228],
  [230, 8, 241], [235, 23, 261], [240, 45, 290], [242, 57, 311], [244, 69, 331],
  [246, 84, 355], [248, 100, 387], [250, 121, 430], [251, 134, 458],
];
/** 第 3 行的光标路径（上面按光标白色部分的上沿量，箭尖的黑边再高 12）；选别的行时整条路径上下挪整行 */
export function cursorAt(f: number, choice: number) {
  const dy = (choice - 3) * ROWS.h * U;
  return { x: lerpKeys(CURSOR.map(([k, x]) => [k, x]), f), y: lerpKeys(CURSOR.map(([k, , y]) => [k, y]), f) + dy - 12 };
}
/** 光标进来时箭头转正朝上（顺时针约 24°，绕箭尖），停下之前转回原样（参考片第 126–144 帧逐三帧看） */
export function cursorTiltAt(f: number) {
  return lerpKeys([[125, 24], [129, 22], [132, 16], [135, 10], [138, 4], [141, 1], [144, 0]], f);
}
/** 箭尖进到选中那一行（第 136 帧）起高亮 */
export const HOVER = 136;
/** 点下去：第 188 帧扣掉材料、物品带上附魔光效；第 189 帧三行报价收起 */
export const CLICK = 188;
export const CLEAR = 189;

// f135 已半亮，f188 取消高亮后仍能看到一帧普通报价。
export function highlightAt(frame: number, enabled: boolean) {
  const tick = frame + 1e-6;
  if (!enabled || tick < HOVER - 1 || tick >= CLICK) return 0;
  return tick < HOVER ? .5 : 1;
}

/** 同一张价表决定每一档能不能成交和扣多少：余额够才可用 */
export function affordable(stock: number, cost: number) {
  return stock >= cost;
}
/** 确认后的余额：够就扣，不够原样不动 */
export function stockAfter(stock: number, costs: readonly number[], choice: number) {
  const cost = costs[choice - 1] ?? Infinity;
  return affordable(stock, cost) ? stock - cost : stock;
}

/** 成交时收起材料，选择显示余额时仍按价表扣费。未成交时保留原有材料。 */
export function materialVisible(frame: number, deal: boolean, left: number, showBalance: boolean) {
  if (frame + 1e-6 < LAPIS_START) return false;
  if (deal && frame + 1e-6 >= CLICK) return showBalance && left > 0;
  return deal || left > 0;
}

export const CUES = { lapis: LAPIS_START + 1, item: ITEM_START + 1, click: CLICK };
