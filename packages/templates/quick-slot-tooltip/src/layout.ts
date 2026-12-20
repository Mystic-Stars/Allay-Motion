import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 30, outStart: 180, outEnd: 208 };
export const ARRIVALS = [11, 16, 22, 29];
// 从每格墨迹面积开方，再扣除整块底板的缩放。各件的回落速度不同。
const POP: Keys[] = [
  [[-0.5, 0], [0, 0.08], [1, 0.32], [2, 0.62], [4, 0.88], [7, 1.04], [10, 1.1], [13, 1.1], [19, 1.04], [24, 1]],
  [[-0.5, 0], [0, 0.08], [1, 0.36], [2, 0.65], [4, 0.9], [8, 1.04], [13, 1.08], [19, 1]],
  [[-0.5, 0], [0, 0.07], [1, 0.33], [2, 0.61], [4, 0.84], [8, 1.04], [12, 1.07], [18, 1]],
  [[-0.5, 0], [0, 0.24], [1, 0.59], [2, 0.73], [4, 0.9], [7, 1.02], [11, 1.04], [17, 1]],
];
export function pieceAt(f: number, i: number) {
  return lerpKeys(POP[i]!, f - ARRIVALS[i]!);
}
export function trayAt(f: number) {
  const width = lerpKeys([
    [1, 0], [2, 3], [3, 11], [4, 25], [5, 49], [6, 89], [7, 150], [8, 215], [9, 265], [10, 293], [11, 311], [12, 325],
    [15, 343], [17, 347], [18, 347], [20, 345], [24, 329], [27, 317], [30, 313], [40, 316], [44, 317], [120, 332], [180, 344],
    [190, 353], [194, 361], [198, 375], [200, 385], [202, 399], [206, 447],
  ], f);
  return { scale: width / 313, alpha: lerpKeys([[199, 1], [200, 0.95], [201, .8], [202, 0.63], [203, .46], [204, .30], [205, 0.16], [206, 0]], f) };
}
export function dock(slot: number, right: boolean) {
  const x = (slot - 5) * 40;
  return { x, captionX: Math.min(92, Math.max(-92, x + (right ? 68 : -68))) };
}

// 参考片中四个穿戴件的可见轮廓不同，校准模型的中心、宽高和摆角。
export const FIT = {
  head: { x: 0, y: -5, width: .93, height: 1.18, yaw: -.08 },
  chest: { x: -1, y: 1, width: 1.04, height: 1.02, yaw: -.08 },
  legs: { x: 0, y: 1, width: 1.35, height: 1.07, yaw: -.08 },
  feet: { x: -2, y: 3, width: .97, height: .86, yaw: -.55 },
} as const;
