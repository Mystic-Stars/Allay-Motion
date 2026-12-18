// 27 和 197 的横杆、折线分别测量。坐标以 540 高的原片左上为原点。
import { countAt } from './digit-slots';
import { lerpKeys, type Keys, type RefSegments } from './ref-track';

export const BANNER_SEG: RefSegments = { inStart: 1, inEnd: 71, outStart: 213, outEnd: 251 };
const ROD: Keys = [
  [9, -28], [12, 6], [15, 47], [18, 71], [21, 92], [24, 109], [27, 124], [30, 136], [33, 147],
  [36, 157], [39, 165], [42, 173], [45, 179], [48, 184], [52, 189], [56, 194], [60, 197],
  [66, 201], [70, 204], [80, 206], [88, 207], [214, 207], [218, 204], [222, 195], [225, 182],
  [228, 161], [230, 141], [232, 113], [235, 61], [238, 10], [241, -40],
];
const FOLD: Keys = [
  [11, -4], [12, 12], [15, 55], [18, 102], [21, 155], [24, 212], [27, 265], [30, 310], [33, 347],
  [36, 378], [39, 405], [42, 428], [45, 448], [48, 470], [52, 500], [214, 500], [216, 475],
  [219, 446], [222, 407], [225, 356], [228, 295], [231, 229], [234, 155], [237, 81], [240, 17], [241, -4],
];
const FADE: Keys = [[19, 0], [24, 0.22], [30, 0.52], [36, 0.75], [45, 0.94], [54, 1], [215, 1], [222, 0.87], [228, 0.57], [233, 0.2], [236, 0]];

export function bannerAt(f: number) {
  const rod = lerpKeys(ROD, f);
  const fold = lerpKeys(FOLD, f);
  return { rod, fold, visible: fold > 0, alpha: lerpKeys(FADE, f) };
}

export function scoreAt(f: number, start: number, end: number) {
  const frame = Math.round(f * 1e6) / 1e6;
  // 197 的倒数在第 82 帧向上取整，后面三个半数帧向下取整。只校正原片这组读数。
  if (start === 100 && end === 0 && (frame === 104 || frame === 126 || frame === 148)) {
    return Math.floor((159 - frame) * 100 / 88);
  }
  const p = (frame - 71) / 88;
  return countAt(end < start ? 1 - p : p, Math.min(start, end), Math.max(start, end), (v) => v + 1e-10);
}
