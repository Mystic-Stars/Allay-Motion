import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 115, outStart: 1097, outEnd: 1190 };
export const TURN_SOUNDS = [280, 401, 525, 638, 753, 887, 1001];
export function annotation(centers: readonly number[], line: number) {
  return centers[Math.min(centers.length, Math.max(1, line)) - 1] ?? null;
}
// 封面和封底合拢时书脊分别在左侧、右侧。平移书脊的轨迹与翻动纸张的转角分开。
export function bookAt(f: number, spreads: number) {
  const width = lerpKeys([[6, 0], [12, 8], [16, 16], [20, 34], [24, 60], [28, 122], [32, 180], [36, 192], [40, 174], [44, 162], [48, 164], [54, 170], [115, 168]], f);
  const hinge = lerpKeys([[0, 2], [50, 2], [58, 6], [64, 12], [72, 28], [80, 52], [88, 67], [100, 78], [116, 84], [1096, 84], [1104, 87], [1111, 117], [1123, 148], [1144, 166], [1191, 166]], f) - 84;
  const drop = lerpKeys([[1140, 0], [1150, 6], [1159, 21], [1165, 37], [1171, 63], [1177, 103], [1180, 131], [1183, 171], [1186, 229], [1189, 321]], f);
  const tilt = lerpKeys([[0, -0.012], [52, -0.018], [115, -0.022], [160, -0.012], [240, 0.018], [390, -0.01], [600, 0.018], [840, -0.011], [1000, 0.01], [1100, 0], [1140, -0.014]], f);
  const turn = Math.min(spreads - 1, Math.max(0, Math.floor((f - 256) / 120) + 1));
  // 翻页外缘在第 268 帧距书脊约 82 像素，第 270–271 帧越过书脊，第 272 帧已在左侧。
  const phase = lerpKeys([[256, 0], [262, 0.1], [265, 0.19], [268, 0.337], [270, 0.463], [272, 0.59], [274, 0.67], [276, 0.73], [280, 0.824], [284, 0.89], [290, 1]], f - (turn - 1) * 120);
  return { hinge, scale: width / 168, drop, tilt, turn, phase, closing: lerpKeys([[1097, 0], [1104, 0.16], [1111, 0.55], [1126, 1]], f) };
}
// 封面先翻，最后一张内页约第 98 帧过中线。纸面前后各一层，背面不镜像文字。
export const fan = (f: number, leaf: number) => lerpKeys([
  [59, 0], [66, 0.17], [70, 0.34], [73, 0.5], [75, 0.59], [78, 0.72],
  [81, 0.815], [84, 0.9], [90, 1],
], f - leaf * 3.5);

// 沿翻动方向改变齐次坐标的 w。书脊处 w=1，外缘最多放大 20%，保持实测的水平投影宽度。
export function leafProjection(angle: number) {
  const depth = -Math.sin(angle);
  const outerW = 1 - Math.abs(depth) / 6;
  return { width: Math.cos(angle) * outerW, depth, perspective: -depth / (168 * 6) };
}
