import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 55, outStart: 218, outEnd: 265 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const CROSS = 79;
// 让前一项始终在目标右边一格，第四张只补在外侧。第 1 项跨末格时也只移动一格。
export function order(select: number) {
  return select === 1 ? [2, 3, 4, 1] : [2, 3, 1, 4];
}
export function cardStep(f: number, select: number, i: number) {
  const dx = i - order(select).indexOf(select) - (dial(f, select).current - select);
  return dx - 8 * Math.floor((dx + 4) / 8);
}
export function dial(f: number, select: number) {
  const move = lerpKeys([[65, 0], [72, 0.13], [CROSS, 0.5], [88, 0.91], [99, 1.05], [115, 1]], f);
  const expand = lerpKeys([[123, 0], [132, 0.31], [143, 0.76], [154, 0.92], [177, 1]], f);
  const drop = lerpKeys([[218, 0], [225, 2], [232, 15], [239, 46], [246, 113], [250, 195], [251, 227],
    [252, 264], [253, 300], [254, 329], [255, 370]], f);
  const current = select + 1 - move;
  return { active: f < CROSS ? select % 3 + 1 : select, current, expand, drop };
}
// 默认动画以橙色正面的中线为准，右下另有约 4 单位的暗面。数字模式仍在 f79 过格。
export function carousel(f: number) {
  const center = lerpKeys([
    [60, 157.5], [62, 157.5], [64, 159.5], [65, 161], [66, 163], [67, 167], [68, 171],
    [69, 177.5], [70, 185.5], [71, 196.5], [72, 207], [73, 219.5], [74, 229.5], [75, 238.5], [76, 246.5],
    [78, 259.5], [79, 264.5], [80, 269], [84, 284.5], [88, 295.5], [92, 302.5],
    [96, 308], [99, 311], [104, 314.5], [108, 316.5], [112, 318.5], [123, 320],
    [128, 318], [132, 315.5], [136, 314], [143, 315.5], [156, 319], [177, 320],
  ], f);
  const width = lerpKeys([
    [60, 140], [68, 141], [72, 145], [76, 150], [78, 152], [80, 153], [88, 156],
    [92, 158], [122, 158], [128, 177], [132, 232], [136, 289], [140, 324], [143, 344],
    [148, 368], [152, 379], [156, 389], [160, 396], [168, 404], [177, 408],
  ], f);
  return { center, width, expand: clamp((width - 158) / 250) };
}
// f1、4、7 依次揭开三层，外围两张在 f55 才到足高。
export function aperture(f: number, distance: number) {
  const d = Math.min(2, Math.round(Math.abs(distance)));
  if (d === 0) return lerpKeys([[0, 0], [1, 1], [4, 10], [6, 28], [8, 59], [10, 99], [12, 133],
    [14, 156], [16, 173], [20, 196], [26, 218], [34, 233], [42, 239], [55, 320]], f);
  if (d === 1) return lerpKeys([[3, 0], [4, 3], [7, 8], [8, 15], [10, 37], [12, 72], [14, 100], [16, 129],
    [20, 157], [26, 183], [30, 194], [38, 205], [48, 210], [55, 320]], f);
  return lerpKeys([[6, 0], [7, 2], [10, 8], [14, 31], [16, 56], [18, 83], [20, 109], [26, 151],
    [30, 168], [38, 190], [48, 204], [55, 210], [60, 320]], f);
}
// 数字在卡名落下之后从下沿升起。两侧卡的字面比中卡小，垂直行程也稍短。
export function badgeAt(f: number, focus: number, expansion: number) {
  const age = f + focus;
  const scale = lerpKeys([[36, 0], [37, 0.1], [39, 0.38], [42, 0.65], [46, 0.84], [52, 1]], age);
  const lift = lerpKeys([[36, 12], [38, 10], [42, 6], [46, 3], [52, 0]], age);
  return {
    scale, drop: lift * (1 + focus * 0.2),
    titleScale: 0.86 + 0.13 * focus + 0.29 * expansion,
    runeHeight: 72 + 10 * focus + 26 * expansion,
    runeInset: 6 + 2 * focus + 4 * expansion,
  };
}
export function pointerInset(f: number) {
  return lerpKeys([[4, 35], [7, 31], [10, 24], [14, 15], [20, 7], [26, 4], [34, 1], [45, 0],
    [124, 0], [128, 2], [132, 11], [138, 22], [143, 27], [150, 31], [158, 35]], f);
}
// 两侧卡片先于中卡展开向外滑动，在视口边缘逐渐消失。
export function positionAt(f: number, index: number, center: number) {
  if (!index) return center;
  const slide = clamp((center - 157.5) / 162.5);
  const settle = lerpKeys([[66, 0], [74, 1], [80, .28], [93, 0]], f);
  const spacing = index < 0 ? 154 + 7 * slide - 3 * settle : 162.5 - 5 * slide + 2 * settle;
  const gap = index < 0 ? 160 : 157;
  const rest = center + Math.sign(index) * (spacing + (Math.abs(index) - 1) * gap);
  if (f <= 123) return rest;
  // 两侧分别量取，不让中卡自身的小幅左偏带动两张邻卡。
  const side = index < 0
    ? lerpKeys([[123, 159], [126, 141], [127, 124], [128, 106], [130, 74], [132, 48], [135, 20],
      [138, -2], [140, -12], [143, -26], [146, -38], [150, -48], [154, -58], [156, -60], [157, -62], [158, -64], [160, -66], [162, -68], [163, -68], [164, -71]], f)
    : lerpKeys([[123, 477.5], [124, 478], [126, 494], [128, 528], [130, 565], [132, 593], [135, 624],
      [138, 646], [140, 658], [143, 672], [146, 684], [150, 696], [154, 705], [156, 708], [157, 711]], f);
  return side + Math.sign(index) * (Math.abs(index) - 1) * 155;
}
// 两行字先从右侧散开，再逐字收紧。首字的横坐标与字距分开采样。
export function descriptionAt(f: number, row: number) {
  const x = row === 0
    ? lerpKeys([[128, 421], [132, 360], [135, 334], [139, 313], [143, 307], [147, 308], [152, 314],
      [156, 318], [160, 322], [165, 323], [171, 322], [180, 321]], f)
    : lerpKeys([[135, 405], [136, 388], [139, 352], [143, 323], [147, 311], [150, 309], [156, 314],
      [161, 320], [167, 324], [171, 325], [181, 323]], f);
  const t = f - row * 7;
  const tracking = lerpKeys([[128, 24], [137, 14], [143, 9], [149, 5], [156, 2.9], [165, 0.4], [174, -0.6], [185, 0]], t);
  const progress = lerpKeys([[128, 0], [132, 0.17], [137, 0.34], [143, 0.52], [150, 0.68], [156, 0.82], [165, 1]], t);
  return { x, tracking, progress };
}
export function gauge(f: number, select: number, values: number[], center = f) {
  const p = dial(center, select);
  const from = values[select % 3]!, value = values[p.active - 1]!;
  const early = clamp((f - 28) / 12) * clamp((124 - f) / 10);
  return { x: 0, value, early, active: p.active, length: 172 * (from + (values[select - 1]! - from) * clamp((f - CROSS) / 16)) / 100 };
}

// 橙卡和两翼的基线比开场紫卡低，展开后收拢到 y175。退场时上下圆角一起离开。
export function panelAt(f: number, selected: boolean, expansion: number, focus = 1) {
  const lift = lerpKeys([[1, 180], [10, 179], [16, 177], [32, 175], [55, 174.5], [81, 177]], f);
  const y = selected ? 177 - 2 * expansion : 177 + (lift - 177) * focus;
  const tail = lerpKeys([[239, 0], [246, 2], [250, 4], [253, 5], [254, 3], [255, 0]], f);
  return { y: y + tail, dx: expansion, height: expansion * (1 - expansion) * 11 };
}
