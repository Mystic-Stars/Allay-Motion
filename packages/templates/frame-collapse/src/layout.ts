// C147，参考片 227。所有几何尺寸用 640 × 360 的屏幕像素，正角度为逆时针。
import { crackStageAt } from '../../_lib/src/crack';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 120, outStart: 168, outEnd: 184 };
export const CRACK_FRAMES = [24, 36, 42, 46, 50, 54, 59, 63, 67, 73] as const;
export const SHATTER_FRAME = 80;
export const crackStage = (f: number) => crackStageAt(f, CRACK_FRAMES);

// 用四条外沿的中段各拟合一条直线，消去旋转后求宽度，避免把扩散阴影算进描边。
const COVER_WIDTH: Keys = [
  [0.5, 0], [1, 34], [2, 106.8], [3, 133.57], [4, 146.17], [5, 152.92], [6, 156.53],
  [7, 158.22], [8, 158.25], [9, 154.87], [10, 150.88], [11, 149.97], [12, 149.7],
  [26, 149.7], [30, 149.89], [34, 150.45], [37, 151.12], [40, 151.96], [43, 153.06],
  [46, 154.31], [50, 156.44], [55, 159.03], [58, 160.44], [61, 161.67], [64, 162.57],
  [67, 163.3], [70, 163.85], [74, 164.29], [78, 164.5], [79, 164.51],
];

const TILT: Keys = [
  [26, 0], [28, 0.19], [30, 0.52], [33, 1.19], [36, 1.74], [38, 1.95], [39, 1.99],
  [40, 1.96], [41, 1.81], [42, 1.57], [43, 1.25], [44, 0.86], [46, 0.02], [47, -0.49],
  [50, -1.8], [51, -2.18], [52, -2.48], [53, -2.75], [54, -2.93], [55, -2.99], [56, -2.88],
  [57, -2.5], [58, -1.95], [59, -1.23], [61, 0.36], [62, 1.15], [63, 1.86], [64, 2.43],
  [65, 2.82], [66, 2.99], [67, 2.73], [68, 1.93], [69, 0.82], [70, -0.43], [71, -1.74],
  [72, -2.85], [73, -3.63], [74, -3.97], [75, -2.74], [76, -0.03], [77, 2.68], [78, 3.95],
  [79, 3.81], [80, 3.23], [81, 2.42], [82, 1.72], [83, 0.88], [84, 0.22], [85, 0],
];

// 格框露出来之后继续缓慢放大，到第 98 帧才回落。最后四帧用运动模糊带的中线量宽。
const SLOT_WIDTH: Keys = [
  [80, 132], [81, 139.7], [82, 146.2], [83, 151.1], [84, 155], [85, 158.7], [86, 161.8],
  [87, 164.4], [89, 168.1], [90, 169.7], [92, 172.5], [94, 174.1], [96, 174.5], [98, 175.25],
  [100, 175.02], [103, 174.44], [106, 173.75], [110, 172.36], [116, 170.38], [120, 169.13],
  [124, 167.98], [128, 166.67], [132, 165.58], [136, 164.61], [140, 163.69], [144, 163.01],
  [148, 162.45], [154, 162.03], [160, 161.76], [168, 161.6], [169, 162.22], [170, 167.78],
  [171, 169.86], [172, 170.62], [173, 171.09], [174, 169.87], [175, 165.42], [176, 156.18],
  [177, 139.49], [178, 111], [179, 71], [180, 29], [181, 0],
];

export function panelAt(frame: number) {
  const cover = frame < SHATTER_FRAME;
  const keys = cover ? COVER_WIDTH : SLOT_WIDTH;
  const width = lerpKeys(keys, frame);
  const speed = lerpKeys(keys, frame + 0.5) - lerpKeys(keys, frame - 0.5);
  return {
    cover,
    width,
    height: cover ? width : width * 1.018,
    angle: lerpKeys(TILT, frame) * Math.PI / 180,
    smear: Math.abs(speed) * 0.34,
  };
}

// 黑框内外轮廓各自退一格。左上高光与右下暗边在内角多包一格。
export function coverTone(x: number, y: number) {
  const left = Math.min(x, 29 - x);
  const top = Math.min(y, 29 - y);
  if (left === 0 && top === 0) return -1;
  if (left === 0 || top === 0 || (left === 1 && top === 1)) return 0;
  if (x >= 28 || y >= 28 || (x === 27 && y === 27)) return 79;
  if (x < 2 || y < 2 || (x === 2 && y === 2)) return 237;
  return 197;
}

// 胸甲格横纵比例略有不同。按第 160 帧的两条中线分别定出每条折边。
// 原点在格框左上，颜色是 8 位灰度。负值是切角外的透明区。
export const SLOT = { width: 161.8, height: 164.6, item: 84.3, itemX: -3.1, shadow: 5.3 };

export function slotTone(x: number, y: number) {
  const right = SLOT.width - x;
  const bottom = SLOT.height - y;
  const dx = Math.min(x, right);
  const dy = Math.min(y, bottom);
  if ((dx < 5.4 && dy < 10.9) || (dx < 10.9 && dy < 5.4)) return -1;
  if (x < 5.2 || y < 5.1 || right < 6.4 || bottom < 6.45 || (dx < 11.25 && dy < 11.25)) return 0;
  if (right < 17.4 || bottom < 17.85 || (right < 23 && bottom < 23.5)) return 82;
  if (x < 15.9 || y < 16.1 || (x < 21.4 && y < 21.8)) return 253;
  if (x < 29.5 || y < 32.1 || right < 30.3 || bottom < 30.3) return 197;
  if (x < 35.1 || y < 37.9) return (bottom < 36.1 || right < 36.4) ? 139 : 47;
  if (right < 36.4 || bottom < 36.1) return 253;
  return 139;
}

// 斜光的中心，横纵归一坐标之和的一半。尾段在右下角减速。
const SWEEP: Keys = [
  [121, -0.29], [124, -0.09], [126, 0.015], [128, 0.128], [130, 0.235], [132, 0.354],
  [134, 0.471], [136, 0.59], [138, 0.706], [140, 0.812], [142, 0.884], [144, 0.953],
  [146, 1.015], [148, 1.072], [151, 1.163], [155, 1.29],
];
export const sweepAt = (frame: number) => lerpKeys(SWEEP, frame);
