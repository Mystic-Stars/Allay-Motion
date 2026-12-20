import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 44, outStart: 200, outEnd: 223 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function serialScale(showSerial: boolean) {
  // 偏转后仍按整个图标对角线为编号预留底部空间。
  return showSerial ? 0.61 : 1;
}
// 原版剑比参考展品略宽。只修正这一件，换物品和编号模式仍按各自的安全区排版。
export function exhibitScale(item: string, numbered: boolean) {
  const fit = serialScale(numbered);
  return item === 'minecraft:diamond_sword' ? { x: .95 * fit, y: .98 * fit } : { x: fit, y: fit };
}

export function lineLayout(group: number, row: number) {
  const dx = [[-.5, -.2], [1.3, 1.1], [1.3, 1.55, -.25]][group]?.[row] ?? 0;
  const width = [[180, 77], [181, 133], [180, 182, 24]][group]?.[row] ?? 186;
  const y = [-58.8, -16.85, 27.6][group]! + row * 11.2;
  return { x: 72 + dx, y, width };
}
// 展签左缘不动，右缘随最长一行变化。无编号时保留原片固定灰框。
export function labelWidth(numbered: boolean, heading: number, body: number) {
  return numbered ? Math.max(154, Math.min(241, Math.ceil(Math.max(heading + 59, body + 48)))) : 241;
}
export function labelAt(f: number, origin: string) {
  const shift = lerpKeys([[14, 315], [15, 285], [16, 258], [17, 247], [18, 234], [19, 219], [20, 199], [21, 177], [22, 153], [23, 131], [24, 113], [25, 97], [26, 84], [27, 73], [28, 65], [29, 57], [30, 50], [32, 39], [34, 30], [36, 23], [38, 17], [40, 13], [42, 9], [45, 5], [48, 3], [52, 1], [55, 0]], f);
  const angle = lerpKeys([[18, 0.33], [27, 0.27], [36, 0.21], [55, 0.19], [90, 0.10], [126, 0.055], [171, 0.17], [218, 0.28]], f);
  const lift = lerpKeys([[15, 68], [27, 28], [36, 10], [45, 0]], f);
  const itemY = lerpKeys([[27, 187], [36, 191], [55, 192], [90, 184], [126, 179], [171, 191], [218, 181]], f);
  return { shift, lift, angle, itemVisible: f >= 18, showOrigin: origin.trim().length > 0 && f > 35, serialY: 274, itemY };
}
// 开场圆心在画面右侧，收尾圆心低于画面。两段用扫描线的交点控制半径。
export function opening(f: number) {
  if (f < 100) return 780 - lerpKeys([[0, 638], [3, 629], [5, 620], [7, 607], [9, 591], [10, 580], [11, 570], [12, 556], [13, 542], [14, 524], [15, 504], [16, 483], [17, 457], [18, 426], [19, 393], [20, 358], [21, 318], [22, 278], [23, 239], [24, 204], [25, 172], [26, 144], [27, 120], [28, 98], [29, 78], [30, 62], [31, 47], [32, 33], [33, 21], [34, 10], [35, 1], [36, -8], [37, -15], [38, -21], [39, -29]], f);
  return 600 - lerpKeys([[190, -87], [194, -72], [198, -60], [202, -40], [206, -9], [207, 2], [208, 12], [209, 25], [210, 37], [211, 52], [212, 68], [213, 86], [214, 108], [215, 134], [216, 164], [217, 200], [218, 241], [219, 280], [220, 313], [221, 337], [222, 354], [223, 362]], f);
}
// 方点先亮，正文稍后开始。输入为空时两者都由调用方隐藏。
export function bulletAt(f: number, index: number) {
  const start = [26, 38, 53][index]!;
  return lerpKeys([[0, 0], [1, 0.12], [2, 0.38], [3, 0.69], [4, 1]], f - start);
}

export function headingCount(f: number, length: number) {
  const progress = lerpKeys([[15, 0], [20, 1], [28, 2], [32, 3], [36, 4], [42, 5], [45, 6], [50, 7], [59, 8]], f);
  return Math.floor(length * progress / 8 + 1e-6);
}

// 以默认文案换行前后的字素数为锚点。每段按自己的总长度归一化。
export function typing(f: number, index: number) {
  if (index === 0) return lerpKeys([[35, 0], [36, 1], [39, 1.8], [40, 2], [43, 3], [46, 4], [49, 6],
    [55, 10], [60, 14], [66, 18], [72, 26], [76, 30], [82, 34], [83, 35], [90, 40], [99, 45], [108, 47]], f) / 47;
  if (index === 1) return lerpKeys([[44, 0], [45, 1], [49, 2], [55, 5], [62, 9], [69, 16], [75, 22],
    [81, 29], [83, 31], [84, 32], [90, 38], [99, 47], [108, 54], [112, 57], [119, 58]], f) / 58;
  return lerpKeys([[61, 0], [62, 1], [66, 2], [69, 3], [72, 5], [75, 9], [81, 15], [87, 22], [90, 25],
    [93, 28], [94, 30], [102, 40], [111, 50], [120, 60], [124, 63], [126, 64], [128, 65], [130, 66], [133, 67]], f) / 67;
}
