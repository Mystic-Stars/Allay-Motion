import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 40, outStart: 190, outEnd: 205 };
export const clamp = (n: number) => Math.max(0, Math.min(1, n));
// 两次擦拭分别量交错行格距，按棋盘亮区的边界拟合半径与距离平方的关系。
const opening = { pitch: 86.94, x: 325.9, y: 28.35, origin: -15 };
const closing = { pitch: 80.5, x: 340.25, y: .15, origin: 363 };
const baseKeys: Keys = [[0, 44], [1, 32.61], [2, 25.4], [3, 16.29], [4, 8.26], [5, 3.17], [6, .78], [7, .06],
  [8, -.21], [10, -1.65], [12, -3.3], [15, -5.89], [18, -7.82], [21, -9.67], [25, -12.28], [31, -17],
  [182, -17], [186, -15.5], [188, -13.02], [189, -14.44], [190, -12.77], [191, -11.56], [192, -10.32],
  [193, -9.31], [194, -7.8], [195, -6], [196, -3.92], [197, -1.92], [198, -.28], [199, 1.02], [200, 15.6], [201, 41]];
const slopeKeys: Keys = [[0, 4.57], [1, 4.57], [2, 4.85], [3, 4.86], [4, 4.37], [5, 3.68], [6, 3.03],
  [7, 2.49], [8, 2.1], [10, 1.65], [12, 1.4], [15, 1.197], [18, 1.049], [21, .967], [25, .913], [31, .65],
  [34, 0], [182, 0], [186, .73], [188, .786], [189, .92], [190, .914], [191, .95], [192, .995], [193, 1.081],
  [194, 1.163], [195, 1.275], [196, 1.433], [197, 1.706], [198, 2.245], [199, 3.532], [200, 5.282], [201, 5.282]];
export function holes(f: number) {
  return { ...(f < 100 ? opening : closing), base: lerpKeys(baseKeys, f), slope: lerpKeys(slopeKeys, f) };
}
export function exhibit(f: number) {
  return {
    side: lerpKeys([[18, 256], [40, 250], [65, 231], [90, 220], [130, 211], [171, 209]], f),
    lift: lerpKeys([[11, 290], [18, 194], [27, 92], [36, 38], [48, 9], [64, 0]], f),
    x: lerpKeys([[18, 180], [40, 184], [65, 194], [90, 201], [130, 206], [171, 207]], f),
    pitch: lerpKeys([[18, 46], [90, 36], [171, 32.5]], f),
  };
}
export function rowAt(f: number, i: number, rows: number, value: number) {
  const onset = 20 + i * (rows <= 3 ? 23 : 15);
  const pitch = Math.min(46, 145 / rows);
  const age = f - onset;
  return { y: -5 + pitch * i, pitch, width: 156 * value / 100 * clamp((age - 14) / 10), age,
    bullet: lerpKeys([[0, 0], [9, 1.58], [18, 1]], age) };
}
export function letterAt(age: number, progress: number) {
  const f = age - 16 * progress;
  return { alpha: clamp(f / 3), y: lerpKeys([[0, 29], [4, -3], [8, -8], [15, 0], [19, 1], [28, 0]], f),
    size: lerpKeys([[0, 0.1], [5, 1.23], [15, 1]], f) };
}
