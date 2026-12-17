import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 40, outStart: 235, outEnd: 368 };
// 共用九行点格。最高位在左，1 仍占一个完整字位。
const GLYPHS = [
  [62,127,99,99,99,99,99,127,62], [14,30,30,14,14,14,14,14,14],
  [126,127,7,127,127,112,112,127,127], [126,127,7,126,127,15,15,127,126],
  [99,99,99,99,127,127,3,3,3], [127,127,96,126,127,3,3,127,126],
  [62,126,96,126,127,99,99,127,62], [127,127,3,6,12,12,24,24,24],
  [62,127,99,99,62,99,99,127,62], [62,127,99,99,127,63,3,63,62],
];
export function pixel(n: number, x: number, y: number) {
  if (n < 1 || x < 0 || x >= 15 || y < 0 || y >= 9) return 0;
  const col = n === 10 ? x % 8 : x - 4;
  if (col < 0 || col > 6) return 0;
  const digit = n === 10 ? Number(x < 8) : n;
  return (GLYPHS[digit]![y]! >> (6 - col)) & 1;
}
export function beatAt(f: number, start: number, descending: boolean) {
  const boundaries = start === 3 ? [0, 81, 156, 235] : Array.from({ length: start + 1 }, (_, i) => 235 * i / start);
  let index = 0;
  while (index < start && f >= boundaries[index + 1]!) index++;
  if (index === start) return { value: 0, next: 0, mix: 0, scale: 0, alpha: 0, index };
  const value = descending ? start - index : index + 1;
  const age = (f - boundaries[index]!) * (start === 3 ? 1 : start / 3);
  const left = (boundaries[index + 1]! - f) * (start === 3 ? 1 : start / 3);
  const next = index + 1 === start ? 0 : descending ? value - 1 : value + 1;
  const mix = descending && next ? lerpKeys([[0, 1], [9, 0]], left) : 0;
  const scale = descending && index > 0 ? 1 : lerpKeys([[3, 0], [5, 0.02], [10, 0.17], [15, 0.47], [20, 0.66], [25, 0.78], [30, 0.85], [40, 0.94], [50, 0.98], [60, 1]], age);
  return { value, next, mix, scale, alpha: descending && next ? 1 : lerpKeys([[0, 0], [2, 0.14], [5, 0.65], [10, 1]], left), index };
}
export function dotAt(beat: ReturnType<typeof beatAt>, x: number, y: number) {
  return pixel(beat.value, x, y) * (1 - beat.mix) + pixel(beat.next, x, y) * beat.mix;
}
export function finishAt(f: number) {
  const shake = lerpKeys([[286, 0], [289, -4], [292, 12], [295, -2], [298, 3], [301, 0]], f);
  return {
    x: -9 + shake,
    y: lerpKeys([[240, -263], [244, -188], [247, -139], [250, -106], [253, -83], [259, -52], [265, -33], [274, -14], [286, -3], [292, 5], [299, -7]], f),
    alpha: lerpKeys([[240, 0], [241, 1], [300, 1], [303, 0]], f),
    // 以星芒对角处的亮区边界测量星核，光环另量内外边界，末段再次收进画面。
    radius: lerpKeys([[285, 0], [291, 12], [295, 23], [298, 43], [300, 66], [301, 118], [302, 194], [303, 272], [304, 301], [305, 334], [307, 342], [308, 392], [322, 392], [324, 300], [325, 230], [326, 172], [327, 126], [328, 0]], f),
    inner: lerpKeys([[300, 35], [301, 55], [302, 82], [303, 198], [304, 221], [305, 289], [307, 300], [308, 352], [309, 378], [322, 378], [324, 294], [325, 224], [326, 166], [327, 120], [328, 0]], f),
    core: lerpKeys([[300, 27], [301, 33], [302, 54], [303, 114], [304, 114], [305, 122], [307, 126], [308, 148], [310, 157], [312, 157], [314, 148], [315, 124], [317, 121], [319, 98], [320, 69], [322, 62], [323, 41], [324, 34], [325, 14], [327, 7], [328, 0]], f),
    angle: lerpKeys([[300, -40], [301, -28], [302, -22], [303, -14], [304, -13], [305, -3], [307, -2], [308, 5], [309, 5], [310, 12], [312, 12], [314, 16], [317, 22], [319, 25], [322, 28], [327, 31]], f),
    fade: lerpKeys([[313, 1], [320, 0.64], [325, 0.17], [327, 0.1], [328, 0]], f),
  };
}
