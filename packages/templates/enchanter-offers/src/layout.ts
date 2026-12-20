import { lerpKeys } from '../../_lib/src/ref-track';

// C134 书台三选：按参考片 101（60 fps、314 帧）的帧号量。坐标是 1920×1080 的像素，原点在画面中心、y 向下；
// 界面的一个像素（GUI 像素）是 12。参考片第 1–11 帧面板还在画面下面，导出的第 n 帧就是参考片的第 n 帧。
export const SEG = { inStart: 1, inEnd: 72, outStart: 248, outEnd: 312 };
export const U = 12;

/** 面板外框（含黑边）：147 × 68 个 GUI 像素，居中 */
export const PANEL = { x: -882, y: -408, w: 1764, h: 816 };
/** 三个大格（19.5 GUI 像素见方）：左、中、右的中心 */
export const SLOT = 234;
export const SLOTS = [{ x: -680, y: 129 }, { x: 0, y: 129 }, { x: 680, y: 129 }];
/** 上面的小格（工作台图标）：13 GUI 像素见方 */
export const STATION = { x: 0, y: -171, size: 156, icon: 120 };
/** 物品图标边长（16 GUI 像素） */
export const ITEM = 192;
/** 两个箭头：尾在 ±472、尖在 ±208，中线 y = 135；杆 3 GUI 像素粗，头 7 列、从 14 格高每列减 2 */
export const ARROW = { tail: 472, tip: 208, y: 135, shaft: 36, headCols: 7 };

/** 面板往下的偏移：参考片第 12 帧从画面下面冒出来，第 72 帧落定；第 250 帧起往下滑出，第 297 帧出画 */
export function panelOffsetAt(f: number) {
  return 3 * lerpKeys([
    [1, 400], [11, 352], [12, 309], [13, 271], [14, 239], [15, 213], [16, 191], [17, 174], [18, 160], [19, 147], [20, 136], [21, 126], [22, 117],
    [23, 108], [24, 101], [25, 94], [26, 88], [27, 82], [28, 76], [29, 71], [30, 66], [31, 62], [32, 58], [33, 54], [34, 50], [35, 47], [36, 43],
    [37, 40], [38, 37], [39, 35], [40, 32], [42, 27], [44, 23], [46, 19], [48, 16], [50, 13], [52, 10.7], [54, 8.5], [56, 6.6], [58, 5], [60, 3.6], [64, 1.6],
    [68, .43], [72, 0], [248, 0], [252, .48], [256, 2.3], [260, 5.6], [262, 8], [264, 11], [266, 14], [268, 18], [270, 23], [272, 28], [274, 35], [276, 42],
    [278, 50], [280, 60], [282, 71], [284, 84], [286, 100], [288, 119], [290, 142], [292, 170], [293, 189], [294, 210], [295, 236], [296, 269], [297, 310], [298, 360],
  ], f);
}

/** 两件原料从格子下沿升进格子（被格子裁掉）：往下的偏移 */
export const ITEMS_IN = 77;
export function itemRiseAt(f: number) {
  return lerpKeys([[77, 192], [78, 159], [80, 117], [82, 87], [84, 69], [86, 51], [88, 39], [90, 30], [92, 24], [94, 18], [96, 12], [98, 9], [104, 3], [112, 0]], f);
}
// 两侧箭头有半帧左右的先后差。将覆盖范围按中线长度换算成比例。
export function arrowFillAt(f: number, right = false) {
  const start = right ? 81.2 : 81.75;
  const lead = lerpKeys([[start, 0], [82, right ? 6 : 2], [83, right ? 13 : 9], [84, right ? 19 : 17],
    [86, right ? 31 : 29], [90, right ? 48 : 46], [94, 60], [98, 69], [103, 77], [108, 84], [110, 88]], f);
  return lead / 88;
}

/** 光标（尖端）：第 131 帧从画面下面进来，经过中间格，第 180 帧停在上面的小格上 */
const CURSOR: [number, number, number][] = [
  [128, 30, 600], [132, 36, 537], [136, 45, 510], [140, 57, 468], [144, 72, 408], [148, 87, 291], [150, 90, 219], [152, 90, 141], [154, 81, 72],
  [156, 72, 24], [158, 61, -24], [160, 51, -54], [164, 34, -99], [168, 22, -129], [172, 14, -149],
  [176, 8, -163], [180, 3, -172], [184, 0, -177], [188, -1.5, -181], [193, -1.5, -181],
  [194, 1, -178], [195, 4, -174], [196, 5, -172], [199, 5, -172], [201, 3, -175], [202, 0, -179], [203, -1.5, -181],
];
export const CURSOR_SHOW = { from: 131, to: 258 };
/** 光标进来时箭头转正朝上（顺时针约 25°，绕箭尖），第 157 帧转回原样（参考片第 130–160 帧逐三帧看） */
export function cursorTiltAt(f: number) {
  return lerpKeys([[131, 25], [142, 22], [148, 14], [154, 4], [157, 0]], f);
}
/** 原片第 249 帧黑边仍为零，第 250–257 帧依次透出灰底，第 258 帧消失。 */
export function cursorAlphaAt(f: number) {
  return Math.max(0, Math.min(1, (CURSOR_SHOW.to - f) / 9));
}
export function cursorAt(f: number) {
  return { x: lerpKeys(CURSOR.map(([k, x]) => [k, x]), f), y: lerpKeys(CURSOR.map(([k, , y]) => [k, y]), f) };
}
/** 点下去：小格里的图标第 201–210 帧缩一下 */
export const CLICK = 202;
export function pressAt(f: number) {
  return lerpKeys([[201, 1], [203, 0.86], [207, 0.86], [210, 1]], f);
}
/** 箭头从尾到尖变回白的比例（第 210 帧起，第 234 帧全白） */
export function arrowDrainAt(f: number) {
  return lerpKeys([[210, 0], [212, 0.08], [214, 0.16], [216, 0.24], [218, 0.33], [220, 0.42], [222, 0.51], [224, 0.6], [226, 0.69], [228, 0.78], [230, 0.86], [232, 0.93], [233, 0.966], [234, 1]], f);
}
/** 两件原料往中间滑出格子（被格子裁掉）：横向偏移 */
export function itemSlideAt(f: number) {
  return lerpKeys([[202, 0], [204, 4.5], [208, 13], [210, 21], [212, 32], [214, 44], [216, 60], [218, 81], [220, 110], [222, 148], [224, 192]], f);
}
/** 成品从中间格下沿升上来：往下的偏移 */
export const RESULT_FROM = 221;
export function resultRiseAt(f: number) {
  return lerpKeys([[221, 192], [222, 153], [223, 126], [224, 102], [225, 82], [226, 67], [228, 48], [230, 33], [232, 24], [234, 15], [236, 9], [238, 4], [240, 1], [242, 0]], f);
}

/** 声音：两件原料升进格子、点下去、成品升上来 */
export const CUES = { items: ITEMS_IN + 1, click: CLICK, result: RESULT_FROM };

/** 箭头第 c 列（0 在尾）的颜色：尾是浅青，往尖渐深，头稍亮 */
export const ARROW_COLS = 15 + ARROW.headCols;
export function arrowBlue(c: number) {
  // 分开存列号和颜色（打包去掉类型后元组会被推成 number | number[]，复制出来的 template.js 过不了 checkJs）
  const keys = [0, 6, 10, 14, 15, 21];
  const cols = [[12, 196, 240], [15, 189, 249], [12, 162, 247], [10, 130, 247], [10, 128, 247], [10, 135, 237]];
  let out = cols[0]!;
  for (let i = 1; i < keys.length; i++) {
    const k0 = keys[i - 1]!, k = keys[i]!;
    if (c <= k0 || c > k) continue;
    const t = (c - k0) / (k - k0);
    out = cols[i - 1]!.map((v, j) => Math.round(v + (cols[i]![j]! - v) * t));
  }
  return [out[0]!, out[1]!, out[2]!] as [number, number, number];
}

// 对实拍与原片的轮廓做平移、旋转和镜像配准。只修正对应物品，保留替换物品的资源栈方向。
export function iconPose(key: string, id: string) {
  if (key === 'target' && id === 'minecraft:crossbow') return { scale: .94, mirror: -1, angle: -8, x: -6, y: -3 };
  if (key === 'result' && id === 'minecraft:crossbow') return { scale: .89, mirror: -1, angle: 0, x: 0, y: 1.5 };
  if (key === 'station' && id === 'minecraft:anvil') return { scale: 1.02, mirror: -1, angle: 0, x: 0, y: -1.5 };
  return { scale: key === 'book' && id === 'minecraft:enchanted_book' ? 1.08 : 1, mirror: 1, angle: 0, x: 0, y: 0 };
}
