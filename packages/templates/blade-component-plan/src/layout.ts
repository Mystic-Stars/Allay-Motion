import { lerpKeys } from '../../_lib/src/ref-track';

// 全部按参考片 171（60 fps，476 帧，1920×1080）逐帧量。单位是 1080p 的像素（参考单位），原点在画面中心、y 向下。
// 圆形开合来自 640×360 逐帧取色（非棋盘格像素的外接框 ×3），其余逐帧看图。导出的第 n 帧就是参考片的第 n 帧。
// 含首末帧共 476 帧。f467 起的空尾属于退出段，收口和褪色仍按原帧号取样。
export const SEG = { inStart: 1, inEnd: 110, outStart: 430, outEnd: 474 };

// 原片 171 的圆窗按 60×60 个矩形格混合。单位仍为 1080p 像素。
// f451–464 保留中线测量锚点。f441 起四角已在退，不能等到中线右端收回才开始退场。
export function irisAt(f: number) {
  return lerpKeys([
    [28, 0], [29, 5.55], [30, 7.35], [31, 9.6], [32, 14.7], [33, 21], [34, 26], [35, 35],
    [36, 43], [37, 54], [38, 64], [39, 77], [40, 91], [41, 110], [42, 129], [43, 152],
    [44, 181], [45, 214], [46, 253], [47, 301], [48, 357.6], [49, 424.5], [50, 497],
    [51, 570], [52, 636], [53, 694], [54, 744], [55, 787.2], [56, 825], [57, 858],
    [58, 887], [59, 913.5], [60, 937.2], [61, 958], [62, 978], [63, 995], [64, 1010],
    [66, 1037.4], [68, 1060], [70, 1080], [71, 1090.5], [72, 1098], [73, 1110],
    [440, 1110], [441, 1099], [442, 1090], [443, 1079], [444, 1066], [445, 1050], [446, 1030],
    [447, 1005], [448, 973], [449, 932], [450, 878], [451, 801], [452, 705], [453, 543],
    [454, 407], [455, 304], [456, 232], [457, 180], [458, 150], [459, 107], [460, 82],
    [461, 60], [462, 43], [463, 30], [464, 19], [465, 14.7], [466, 8.1], [467, 0],
  ], f);
}

/** 马赛克格子边长：开合时底图和圆边是一格一格的，第 62 帧变清楚，收起时又变粗 */
export function blockAt(f: number) {
  return lerpKeys([[28, 30], [46, 24], [54, 12], [62, 0], [440, 0], [450, 18], [462, 30]], f);
}
/** 收口时前景同步失焦。利用快门内成对的时刻在两个方向采样，帧心和关闭模糊时均不偏移。 */
export function focusOffset(frame: number, phase: number) {
  const radius = lerpKeys([[425, 0], [440, 3], [447, 5], [451, 6], [458, 9]], frame);
  if (!radius || Math.abs(phase) < 1e-8) return { x: 0, y: 0 };
  const angle = phase * 2 * Math.PI;
  return { x: radius * Math.sin(2 * angle), y: radius * Math.sin(3 * angle) };
}

/** 饱和度：收起前整幅褪成灰（参考片平均饱和度第 405 帧起降，第 458 帧到底） */
export function saturationAt(f: number) {
  // 秒换算回帧时，中心可能落在 405.00000000000006。只消除端点的浮点误差。
  if (f <= 405 + 1e-10) return 1;
  if (f >= 458 - 1e-10) return 0;
  return (458 - f) / 53;
}

/** 整组往右挪（描述框淡出、合成台出场时）：展示框中心从 0 挪到 388 */
export function shiftAt(f: number) {
  return lerpKeys([
    [286, 0], [290, 4.5], [296, 13.5], [300, 22.5], [304, 37], [308, 57], [312, 89], [314, 112], [316, 146], [318, 190], [320, 242],
    [322, 287], [324, 319], [326, 341], [328, 359], [330, 374], [333, 392], [336, 404], [340, 413], [344, 422], [348, 428], [356, 430.5], [430, 432],
  ], f);
}

// ---- 物品和展示框 ----
export const ITEM = { x: 1.5, y: 80, height: 515 };
// 以金色弓梢和握把的质心量出停留时的浮动。横移、四角及星条均不受影响。
export function bowLift(f: number) {
  return 22.5 * Math.cos((f - 99) * 2 * Math.PI / 103.4);
}
/** 物品第 50 帧从一点长出，第 55 帧到原大，第 56 帧略冲过 */
export function itemScaleAt(f: number) {
  return lerpKeys([[49.5, 0], [50, 0.05], [51, 0.12], [52, 0.28], [53, 0.55], [54, 0.82], [55, 0.98], [56, 1.03], [58, 1]], f);
}
export const FRAME = { x: 1.5, y: 98, w: 549, h: 567, corner: 30, line: 3 };
/** 展示框顺时针画：右上、右下两角先弹出（50–52），右边由上往下（53–55），下边由右往左（56–60），
 *  左边由下往上（59–63），上边由左往右（62–66）；左下角 59、左上角 63 弹出 */
export function frameAt(f: number) {
  const pop = (a: number) => lerpKeys([[a - 0.5, 0], [a, 0.3], [a + 1, 1.15], [a + 2, 1]], f);
  return {
    tr: pop(50), br: pop(50.5), bl: pop(59), tl: pop(63),
    right: lerpKeys([[53, 0], [55, 1]], f),
    bottom: lerpKeys([[56, 0], [60, 1]], f),
    left: lerpKeys([[59, 0], [63, 1]], f),
    top: lerpKeys([[62, 0], [66, 1]], f),
  };
}
export const STARS = { x: -2, y: 430.5, w: 293, h: 78, pitch: 55.5, pixel: 3 };
/** 半星在每行正中分开，保留与整星相同的台阶。 */
export const STAR_ROWS = [1, 3, 5, 5, 9, 11, 13, 11, 9, 5, 5, 3, 1];
export const LINK_Y = 84;
export function starBarAt(f: number) {
  return lerpKeys([[50, 0], [64, 1]], f);
}
/** 逐帧量亮面。音轨的峰比后四颗星先到，声音保留 CUES.stars 的原始时刻。 */
export const STAR_START = [73, 79, 85, 93, 103];
export function starAt(f: number, i: number) {
  const age = f - STAR_START[i]!;
  return age < 0 ? 0 : lerpKeys([[0, .04], [1, .83], [2, 1.21], [3, 1.33], [5, 1.33], [6, 1.29], [7, 1.2], [8, 1.08], [10, 1.02], [11, 1]], age);
}
export function starFill(stars: number, i: number) {
  const s = Math.min(5, Math.max(0, Math.round(stars * 2) / 2));
  return Math.min(1, Math.max(0, s - i));
}

// ---- 标题：两行逐字长出 ----
export const SUBTITLE = { y: -480, size: 7.8, maxWidth: 384, drop: 22 };
export const TITLE = { y: -388.5, size: 16.3, maxWidth: 534, drop: 29 };
export function letterAt(f: number, i: number, line: 'sub' | 'title') {
  const age = line === 'sub' ? f - 46 - 2 * i : f - 55 - 3 * i;
  const k = Math.min(1, Math.max(0, age / (line === 'sub' ? 12 : 14)));
  return k === 0 ? 0 : 1 - (1 - k) ** 3;
}

// ---- 四个描述框：左上、左下、右上、右下；出场顺序 1、2、4、3 ----
export const BOX = { w: 495, h: 145, x: 670, top: -35, bottom: 243, pad: 31, line: 53, size: 3.9 };
export const BOX_START = [114, 156, 230, 198];
/** 第 b 个框的出场：黑底展开、边框画出；age 是距出场的帧数，两行字按 charAt 打出 */
export function boxAt(f: number, b: number) {
  const age = f - BOX_START[b]!;
  return {
    age,
    panel: lerpKeys([[0, 0], [8, 1]], age),
    border: lerpKeys([[6, 0], [16, 1]], age),
    fade: lerpKeys([[306, 1], [326, 0]], f),
  };
}
/** 打字：第一行在出场后第 6–18 帧、第二行第 18–28 帧依次起字，每个字 4 帧从 0 长到原大 */
export function charAt(age: number, line: 0 | 1, i: number, n: number) {
  const [a, b] = line === 0 ? [6, 18] : [18, 28];
  const t = a + ((b - a) * i) / Math.max(1, n);
  return Math.min(1, Math.max(0, (age - t) / 4));
}
// ---- 合成台：第 326 帧在左边弹出，第 352 帧起背后铺一块带边的暗底，九格依次放入 ----
const pitch = 120;
export const TABLE = { x: -457.5, y: 93, w: 504, h: 537, pitch, item: 94, gridY: 36, labelX: -1.5 * pitch, labelY: -188, label: 6.6, backing: 303 };
export function tableAt(f: number) {
  return {
    // 前景沿首列左边缘展开，随后向右收稳。后面的暗底保持不动。
    x: lerpKeys([[326, -525], [330, -510], [334, -492], [337, -481.5], [340, -472.5], [343, -468], [350, -459], [354, -455], [360, -454], [370, TABLE.x]], f),
    scale: lerpKeys([[326, 0], [330, .26], [334, .77], [337, .91], [340, .975], [343, 1], [348, 1.007], [354, 1], [358, .9875], [360, .975], [365, .9475], [370, .9375]], f),
    backing: lerpKeys([[352, 0], [362, 1]], f),
    link: lerpKeys([[330, 0], [342, 1]], f),
  };
}
export const SLOT_START = Array.from({ length: 9 }, (_, i) => 343 + 4.3 * i);
export function slotPopAt(f: number, frame: number, start: number) {
  return frame + 1e-6 < start ? 0 : lerpKeys([[0, 0.1], [3, 0.6], [6, 1.12], [8, 1.05], [10, 1]], f - start);
}

/** 声音（参考片音轨逐帧 RMS 的峰）：开合、星、描述、右挪、合成台、收起 */
export const CUES = { open: 45, stars: [73, 77, 83, 89, 99], boxes: [124, 161, 236, 203], shift: 313, table: 325, close: 437 };
