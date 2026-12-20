import { lerpKeys } from '../../_lib/src/ref-track';

// C160，参考片 45，60 fps。首末各一帧的曝光余量已计入片长。
export const SEG = { inStart: 1, inEnd: 39, outStart: 241, outEnd: 285 };
export const CUES = [13, 285] as const;

export function lineWidth(measured: number, target: number, nominal: number) {
  return Math.min(540, target * measured / Math.max(1, nominal));
}

// 每个字从同一条下沿长出。横向先铺开再回弹，横纵速度相互独立。
// 表内是去掉透视后的字心坐标，原点在 640 × 360 参考画面的左上角。
const entryFrames = [3, 4, 6, 8, 12, 13, 15, 17] as const;
const launchDelay = [0, .83, .55, .33, 0, .83, .55, .33] as const;
const columnTracks = [
  [[3, 246], [6, 236.5], [9, 224], [15, 190.5], [18, 177.5], [21, 170.5], [24, 169], [30, 172.5], [36, 175.5], [40, 175]],
  [[4, 272], [6, 270.5], [9, 263], [12, 250], [16, 228.5], [19, 216.5], [22, 210.5], [25, 209.5], [30, 212], [35, 215], [40, 214.5]],
  [[6, 296], [7, 298], [10, 292.5], [13, 282], [18, 258], [21, 249.5], [24, 246], [27, 246.5], [34, 250.5], [39, 251]],
  [[8, 323], [10, 323.5], [12, 321], [15, 309], [19, 293.5], [22, 286], [25, 283], [28, 283.5], [34, 286.5], [39, 287.5]],
  [[12, 364], [14, 365.5], [17, 359.5], [21, 351], [24, 345], [26, 343], [29, 343], [35, 345]],
  [[13, 388.5], [16, 393], [19, 390], [23, 384.5], [26, 381.5], [30, 379], [39, 381]],
  [[15, 422], [17, 427], [20, 428], [23, 426.5], [27, 424], [30, 421.5], [34, 420.5], [39, 421.5]],
  [[17, 456], [19, 462.5], [22, 467], [24, 467.5], [28, 465.5], [32, 463], [38, 462]],
] as const;
const rise = [
  [-1, 0], [0, 17], [1, 23], [2, 30], [3, 35], [4, 40], [5, 44],
  [6, 48], [7, 51], [8, 53], [10, 55], [12, 55], [15, 53], [18, 51],
  [20, 49], [23, 48], [28, 48], [32, 49],
] as const;
const fall = [
  [247, 0], [249, .8], [252, 2.1], [255, 5], [257, 7.6], [259, 11],
  [261, 15.1], [263, 20], [265, 26.6], [267, 34], [268, 38.6],
  [269, 43.5], [270, 49], [271, 54.5], [272, 61.5], [273, 68.6],
  [274, 77.1], [275, 86.4], [276, 96.8], [277, 108.8], [278, 123.1],
  [279, 139.8], [280, 160.1], [281, 183], [282, 211], [285, 335],
] as const;

export function sample(f: number) {
  const drop = lerpKeys(fall, f);
  return { drop, stretch: 1 + drop / 3900, visible: f >= 2.5 && f < 281.5 };
}

/** 自定义长度时在相邻两条实测轨迹间插值，空格只参与排版。 */
export function letterAt(f: number, index: number, count: number) {
  const phase = count > 1 ? 7 * index / (count - 1) : 0;
  const a = Math.floor(phase);
  const b = Math.min(7, a + 1);
  const mix = (x: number, y: number) => x + (y - x) * (phase - a);
  const start = mix(entryFrames[a]!, entryFrames[b]!);
  const offset = (i: number) => lerpKeys(columnTracks[i]!, f) - lerpKeys(columnTracks[i]!, 40);
  const age = f - start;
  const delay = mix(launchDelay[a]!, launchDelay[b]!);
  const height = age < -.5 ? 0 : lerpKeys(rise, age - delay * .86 * Math.min(1, age + 1));
  return { height, shift: count > 1 ? mix(offset(a), offset(b)) : 0 };
}
