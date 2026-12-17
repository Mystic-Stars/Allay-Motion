import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 54, outStart: 194, outEnd: 211 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const MOTES = { count: 19, size: 13, color: '#EA4AE9', life: 141, speed: 3.1 };

export function tagAt(f: number, i: number, radius: number) {
  const age = f - [23, 51, 76][i]!;
  const u = clamp(age / 10);
  const v = (radius - 72) * (1 - u);
  return { x: 78 + v * Math.cos(u * Math.PI), y: 176 + 43 * i + (1 - u) * 6 - v * .32,
    size: lerpKeys([[0, 0], [2, .48], [7, 1.08], [12, 1]], age), opacity: clamp(age / 9),
    ring: lerpKeys([[0, 0], [2, .46], [9, 1], [12, .88], [16, 0]], age) };
}

export function readingAt(f: number, row: number, index: number, count: number) {
  const age = f - [33, 61, 86][row]! - 12 * index / Math.max(1, count - 1);
  return { opacity: clamp(age * .84), drop: (1 - clamp(age / 4)) * 2 };
}

// 斜擦两侧在 y5 与 y355 的交点相距约 92，按像素中心换算半宽。
export const wipeCenter = 319.4;
export const wipeSlope = .265;
export function aperture(f: number) {
  return lerpKeys([[0, 0], [1, 13.5], [2, 19.5], [3, 26.5], [4, 35], [5, 45.5], [6, 57.5], [7, 70.5],
    [8, 86.5], [9, 103.5], [10, 121.5], [11, 140.5], [12, 160.5], [13, 179.5], [14, 197.5], [15, 215],
    [16, 231.5], [17, 246.5], [18, 260.5], [19, 273.5], [20, 285.5], [21, 296.5], [22, 306.5], [23, 315.5],
    [24, 324.5], [25, 332.5], [26, 339.5], [27, 345.5], [28, 351.5], [29, 357.5], [30, 362.5], [31, 368],
    [194, 368], [195, 364.5], [196, 354.5], [197, 343.5], [198, 331.5], [199, 316.5], [200, 299], [201, 278.5],
    [202, 255.5], [203, 228], [204, 197.5], [205, 163.5], [206, 128.5], [207, 95], [208, 66.5], [209, 43.5],
    [210, 26], [211, 14.5], [212, 0]], f);
}
export function star(f: number, radius: number) {
  const bob = Math.sin((f - 26) * .059);
  return { y: 173 - radius * .08 * bob,
    x: lerpKeys([[9, 449], [14, 453], [24, 458], [40, 463]], f),
    pitch: lerpKeys([[9, 1.25], [14, .84], [24, .52], [40, .32], [65, .28]], f),
    yaw: lerpKeys([[9, -.83], [14, -.51], [24, -.36], [40, -.17], [65, -.12]], f),
    roll: lerpKeys([[9, .47], [14, .29], [24, .12], [40, .02], [65, -.01]], f) + .016 * bob,
    scale: lerpKeys([[9, 0], [14, .68], [18, .8], [24, .9], [32, .97], [40, 1]], f),
    span: aperture(f) };
}
