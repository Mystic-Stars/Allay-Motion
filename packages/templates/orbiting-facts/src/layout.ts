import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 100, outStart: 285, outEnd: 318 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function specimen(f: number) {
  const edge = lerpKeys([[285, 0], [291, 2], [296, 13], [301, 41], [306, 98], [311, 194], [316, 380], [319, 660]], f);
  const x = lerpKeys([[13, -347], [17, -303], [25, -222], [32, -191], [48, -180]], f);
  const scale = lerpKeys([[13, 0.68], [17, 0.82], [25, 0.92], [48, 1]], f);
  const lift = lerpKeys([[13, 238], [17, 182], [25, 69], [32, 29], [36, 22], [40, 14], [44, 7], [48, 4], [54, 3], [72, -1], [85, 0], [100, 5], [108, 8], [195, 0], [301, 2]], f);
  return { x, y: 6 + Math.sin(f / 23) * 4, angle: 0.315 + Math.sin(f / 34) * 0.036, edge, lift, scale };
}
// 将画面分成六条等高区域，按各区可辨的烟雾比例拟合开孔时间。
export function smokeAt(f: number) {
  return [
    lerpKeys([[16, 0], [17, 3], [18, 16], [20, 38], [22, 53], [25, 72], [28, 83], [31, 92], [34, 100]], f),
    lerpKeys([[15, 0], [16, 4], [17, 16], [19, 36], [22, 65], [25, 86], [28, 97], [30, 100]], f),
    lerpKeys([[14, 0], [15, 2], [17, 25], [20, 61], [22, 85], [25, 97], [27, 100]], f),
    lerpKeys([[13, 0], [14, 1], [15, 9], [17, 42], [20, 77], [23, 96], [25, 100]], f),
    lerpKeys([[12, 0], [13, 2], [14, 5], [15, 18], [17, 49], [20, 86], [23, 100]], f),
    lerpKeys([[11, 0], [12, 0.5], [13, 6], [14, 19], [15, 33], [17, 66], [19, 92], [21, 100]], f),
  ];
}

export function noteAt(f: number, row: number) {
  if (row === 0) return clamp((f - 75) / 11);
  if (row === 1) return lerpKeys([[86, 0], [88, 0.06], [90, 0.38], [93, 0.86], [97, 1]], f);
  if (row === 2) return lerpKeys([[94, 0], [96, 0.065], [98, 0.43], [100, 0.8], [103, 1]], f);
  return lerpKeys([[86, 0], [89, 0.07], [96, 0.52], [100, 0.79], [103, 1]], f);
}

export function leader(f: number, top: boolean, reach: number, note: string) {
  const p = specimen(f);
  const a = p.angle + Math.PI / 4;
  const offset = top ? 81 : -81;
  const x = p.x + offset * Math.cos(a), y = p.y - offset * Math.sin(a);
  return { x, y, end: Math.min(-20, x + reach), shown: !!note.trim() && f >= (top ? 48 : 75) };
}
