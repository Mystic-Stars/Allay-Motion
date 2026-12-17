// 308 的坐标以原片中心为原点，采用 720 高的像素单位。羽毛先弹出再左移，签条从它背后露出。
import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 36, outStart: 123, outEnd: 132 };
const CENTER: Keys = [[1, 345], [5, 349], [8, 345], [11, 337], [14, 326], [16, 308], [18, 288], [21, 255], [24, 232], [27, 216], [30, 207], [33, 200], [36, 198], [39, 198], [42, 204], [45, 210], [50, 214], [56, 216]];
const HEIGHT: Keys = [[0, 0], [1, 88], [2, 168], [3, 216], [4, 248], [5, 274], [6, 288], [7, 308], [9, 322], [11, 336], [15, 338], [31, 338], [36, 332], [39, 324], [42, 312], [45, 298], [48, 290], [52, 284], [56, 280]];
const EDGE: Keys = [[13, 373], [14, 413], [15, 449], [16, 481], [17, 505], [18, 521], [19, 533], [20, 541], [22, 551], [25, 562], [28, 571], [31, 577], [35, 582], [37, 581], [40, 577], [44, 566], [48, 558], [54, 554], [58, 553]];
const HALF: Keys = [[31, 88], [37, 86], [40, 83], [44, 78], [48, 76], [53, 74]];
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function poseAt(f: number) {
  const x = lerpKeys(CENTER, f);
  const right = lerpKeys(EDGE, f);
  return {
    x: x - 340, scale: lerpKeys(HEIGHT, f) / 280,
    itemAlpha: clamp((133 - f) / 3.3),
    panelAlpha: clamp(f - 13) * clamp((133 - f) / 10),
    left: x - 340, right: right - 340, half: lerpKeys(HALF, f),
  };
}

export function tallyAt(f: number, start: number, end: number) {
  const value = countAt((f - 36) / 72, start, end, (p) => p);
  return { value, groups: Math.floor(value / 5), rest: value % 5 };
}

export function cueFrames(start: number, end: number): number[] {
  if (start === end) return [7, 47];
  const frames = [7];
  for (let f = 37; f <= 108; f++) {
    const current = tallyAt(f, start, end);
    if (current.groups !== tallyAt(f - 1, start, end).groups) frames.push(f);
  }
  return frames;
}
