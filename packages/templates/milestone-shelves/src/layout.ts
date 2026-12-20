import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { rowStagger } from '../../_lib/src/slot-row';

// 参考片 203 的最后一格在第 182 帧出画。剩余空场属于退出段，不拉慢格子。
export const SEG = { inStart: 1, inEnd: 74, outStart: 104, outEnd: 203 };

// 640 × 360。每格与自身停稳图形配准，扣除错开的帧数后取中位数。
// 边缘只剩少量像素时由上沿反推中心，移出画面后保持在画外。
const CENTER_Y: Keys = [
  [0, 447], [2, 403], [3, 381.9], [4, 361.44], [5, 341.93], [6, 324.79], [7, 310.28],
  [8, 297.8], [9, 287.2], [10, 278.03], [11, 270.03], [12, 262.89], [13, 256.5],
  [14, 250.76], [15, 245.53], [17, 236.41], [19, 228.67], [21, 222.02], [22, 219.03],
  [25, 211.23], [27, 206.86], [29, 202.95], [32, 198.01], [35, 193.88], [39, 189.44],
  [43, 186.06], [48, 183.07], [53, 181.14], [58, 180.17], [61, 180], [104, 180],
  [110, 181.04], [114, 182.22], [120, 185.12], [124, 187.95], [129, 192.61], [133, 197.47],
  [135, 200.33], [138, 205.43], [141, 211.41], [143, 216.07], [145, 221.42], [147, 227.45],
  [149, 234.43], [150, 238.3], [152, 247.09], [153, 252.06], [154, 257.53], [155, 263.57],
  [156, 270.22], [157, 277.76], [158, 286.16], [159, 295.93], [160, 307.19], [161, 320.34],
  [162, 335.38], [163, 352.48], [164, 371.6], [165, 391.95], [166, 415],
];

export function shelfAt(frame: number, index: number, count: number, scale: number) {
  const local = frame - rowStagger(count) * index;
  const offset = lerpKeys(CENTER_Y, local) - 180;
  // 按格高补偿画外行程，缩小整行时格心仍在屏幕正中停住。
  const y = 180 + offset * (1 + (scale - 1) * 46 / 223);
  const x = 318.72 + (index - (count - 1) / 2) * 106.5 * scale;
  return { x, y, visible: local >= 1.5 && local < 166.5 };
}

// 物品栏模型的透明留边不同。补偿跟着物品走，单位同上，不改变用户换入的其他物品。
export function itemFit(id: string) {
  switch (id) {
    case 'minecraft:golden_apple': return { scale: 1.08, x: 0, y: 0 };
    case 'minecraft:ancient_debris': return { scale: .97, x: -.5, y: 0 };
    case 'minecraft:beacon': return { scale: .97, x: -.5, y: 0 };
    case 'minecraft:end_crystal': return { scale: 1.09, x: -1.55, y: 0 };
    case 'minecraft:dragon_egg': return { scale: 1.24, x: 0, y: -2.6 };
    default: return { scale: 1, x: 0, y: 0 };
  }
}
