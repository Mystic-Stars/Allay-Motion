import type { SetupContext } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

// 参考时钟从第 1 帧起算，首末一帧的保护由 overlayWindows 提供。
export const SEG = { inStart: 1, inEnd: 40, outStart: 178, outEnd: 221 };
export const MAIN = 7;
export const JOIN = 104;
export const ADMIT = 113;
export const SWEEP = 133;
export const CUES = [
  [18, 'sound', 'volume'],
  [ADMIT, 'joinSound', 'joinVolume'],
  [135, 'shineSound', 'shineVolume'],
  [178, 'closeSound', 'closeVolume'],
] as const;

// 同一帧相邻两道上高光的间距略有差异，尤其是第 5、6 队。第 10 队只露出名签。
export const ROW_OFFSET = [-613.7, -525.9, -441.1, -353.7, -266.2, -176.4, -87.9, 0, 88.5, 176.6] as const;
export const SLOT_X = [223.6, 269.8, 314.6, 359.5, 405.9] as const;
export const COUNTS = [2, 3, 0, 5, 5, 2, 4, 5, 3] as const;
export const FACE = 34.25;

// 主队中心的纵坐标。尚在画外时，从能看清的各行高光、外框反推同一条轨迹。
const SCROLL: Keys = [
  [2, 1025], [3, 1002], [4, 978], [5, 954.5], [6, 929.1], [7, 903.6],
  [8, 878.3], [9, 853.6], [10, 829.3], [11, 806.6], [12, 785.1],
  [14, 746.4], [16, 711.5], [18, 679.9], [20, 651.6], [22, 625.4],
  [24, 601.2], [26, 578.9], [28, 558.2], [30, 538.4], [32, 520.2],
  [34, 502.9], [36, 486.9], [38, 471.8], [40, 457.5], [44, 430.8],
  [48, 406.8], [52, 385.2], [56, 365.8], [60, 347.8], [64, 331.5],
  [68, 316.7], [72, 303.2], [76, 290.8], [80, 279.6], [84, 269.6],
  [88, 260.1], [92, 251.8], [96, 244.1], [100, 237.5], [104, 231.3],
  [108, 225.8], [112, 220.9], [116, 216.8], [120, 213.1], [124, 210.0],
  [128, 207.6], [132, 205.5], [136, 203.95], [140, 202.8], [144, 202.0],
  [149, 201.7],
];

// 右侧先从轨道顶边长出，完全露出后才保持 38.2 的高度向下滑动。
const THUMB_BOTTOM: Keys = [
  [13, 115.7], [14, 121.6], [16, 131.7], [18, 141.1], [20, 149.7],
  [21, 153.3], [24, 164], [26, 170], [30, 180], [34, 189],
  [38, 196.2], [40, 199.5], [44, 205.7], [48, 211], [52, 216],
  [56, 220.2], [60, 224], [65, 228.7], [70, 232.3], [75, 235.5],
  [80, 238.7], [85, 241.2], [90, 243.6], [95, 245.7], [100, 247.5],
  [105, 249.1], [110, 250.3], [115, 251.3], [120, 252.33], [124, 253],
  [130, 253.8], [136, 254.3], [143, 254.7],
];

export const mainY = (frame: number) => lerpKeys(SCROLL, frame);
export const thumbBottom = (frame: number) => lerpKeys(THUMB_BOTTOM, frame);

// 左侧刻度独立滚动，每 10 2/3 单位循环。把相位展开后插值，过周期边界时仍然向上。
const TICKS: Keys = [
  [8, 116], [12, 111], [17, 103.13], [20, 96.52], [23, 88.83], [27, 77.17],
  [30, 68.77], [35, 56.47], [40, 45.87], [45, 36.6], [50, 28.47], [55, 21.32],
  [60, 14.87], [65, 9.22], [70, 4.13], [75, -0.45], [80, -4.37], [85, -7.93],
  [90, -11.15], [100, -16.27], [110, -20.25], [120, -23.06], [130, -25], [140, -26.03], [147, -26.33],
];
export const tickPhase = (frame: number) => lerpKeys(TICKS, frame);

// 滑轨从右上角起笔，顺时针画完四条边。
const RAIL: Keys = [
  [9, 0], [14, 28], [16, 40], [18, 58], [20, 86], [21, 104], [22, 127],
  [23, 152], [24, 178], [25, 201], [27, 237], [29, 262], [31, 281], [33, 296],
  [35, 308], [38, 322], [40, 329.5], [43, 337], [47, 348], [52, 359],
];
export const railLength = (frame: number) => lerpKeys(RAIL, frame);

// 开头前三列在画面下沿也可见从小到大的冲量，后两列的错拍更紧。
const EARLY_POP: Keys = [
  [0, 0], [1, 0.035], [2, 0.09], [3, 0.24], [4, 0.52],
  [5, 0.88], [6, 1.15], [7, 1.25], [16, 1.24], [19, 1.19], [23, 1.02], [24, 1],
];
const COLUMN_START = [4, 11, 18, 25, 29] as const;
const INVITEE: Keys = [
  [92, 0], [93, 0.025], [96, 0.041], [99, 0.072], [101, 0.108], [103, 0.16], [104, 0.185],
  [107, 0.277], [110, 0.425], [113, 0.689], [115, 0.966], [116, 1.104],
  [118, 1.223], [120, 1.245], [124, 1.243], [126, 1.225], [128, 1.181],
  [130, 1.117], [133, 1.06], [136, 1.006], [138, 1],
];

export function faceScale(frame: number, row: number, col: number): number {
  if (row === MAIN && col === 4) return lerpKeys(INVITEE, frame);
  // 前两队的末席在默认阵容中为空。手动增加人数时，赶在队伍卷走前亮相。
  const start = Math.min(COLUMN_START[col]!, row === 0 ? 11 : row === 1 ? 18 : 29);
  return lerpKeys(EARLY_POP, frame - start);
}

// 只重排新成员的入席速度，音效时刻、过冲峰值和缩回阶段仍落在同一帧。
export function inviteFrame(frame: number, ease: (p: number) => number) {
  if (frame <= JOIN || frame >= 120) return frame;
  const progress = Math.min(1, Math.max(0, ease((frame - JOIN) / (120 - JOIN))));
  return JOIN + progress * (120 - JOIN);
}

const GLINT: Keys = [
  [132, 157], [133, 171], [135, 194], [137, 222], [138, 244],
  [139, 270], [140, 302], [141, 331], [142, 353], [143, 370],
  [145, 398], [147, 415], [150, 433], [153, 447], [158, 473],
];
export const glintX = (frame: number) => lerpKeys(GLINT, frame);

// 入场边界按 34 × 19 格阶梯取整。横向越靠外，弧边越低。
const RISE: Keys = [
  [4, 352], [5, 337], [6, 302], [7, 263.5], [8, 241.5], [9, 212.75],
  [10, 192.75], [11, 168.75], [12, 155.25], [13, 136.75], [14, 123.75], [15, 112],
  [16, 95.5], [17, 86], [18, 74.75], [19, 65.25], [20, 56.25], [21, 46.75], [22, 38.25],
  [23, 30.75], [24, 25.75], [25, 20.5], [26, 14.5], [27, 9], [28, 2.75], [29, -6],
  [30, -7.5], [31, -10.5], [32, -14], [33, -16.5], [34, -20],
];
const SAG: Keys = [
  [5, 49], [6, 70], [7, 79], [8, 58.25], [9, 61], [10, 50.75], [11, 53.75],
  [12, 49.75], [13, 48.75], [14, 43], [15, 39.5], [16, 47], [18, 38.25],
  [19, 39.5], [20, 37.5], [21, 39], [22, 36], [23, 39.75], [24, 37], [25, 30.5],
  [26, 33], [27, 33.25], [28, 29], [29, 38], [30, 29.25], [31, 29.5], [32, 26.5], [33, 29.25],
];
const IRIS: Keys = [
  [192, 394], [193, 369], [194, 350.5], [195, 334], [196, 307.5],
  [197, 274], [198, 230.4], [199, 169], [200, 119], [201, 88.9], [202, 67.5],
  [203, 51.6], [204, 36], [205, 28.2], [206, 18.5], [207, 13.5], [208, 9.5],
  [209, 5.8], [210, 3.3], [211, 2.2], [212, 0.4], [213, 0],
];

export const frontY = (frame: number) => lerpKeys(RISE, frame);
export const sag = (frame: number) => lerpKeys(SAG, frame);
export const radius = (frame: number) => lerpKeys(IRIS, frame);
export const disintegrate = (frame: number) => Math.min(1, Math.max(0, (frame - 178) / 16));
const GRID: Keys = [[178, 16], [184, 20], [188, 26], [190, 31], [192, 34], [193, 36], [194, 38],
  [195, 40], [196, 43], [197, 45], [198, 47], [199, 50], [201, 54], [205, 63], [212, 77]];
export const gridWidth = (frame: number) => Math.round(lerpKeys(GRID, frame));

// 以短边为基准；停靠只影响列表，底图和最后的圆窗始终覆盖整个视口。
export function placement({ stage, params }: Pick<SetupContext, 'stage' | 'params'>) {
  const anchor = str(params.anchor, 'center').toLowerCase();
  const x = anchor.includes('left') ? -1 : anchor.includes('right') ? 1 : 0;
  const y = anchor.includes('top') ? 1 : anchor.includes('bottom') ? -1 : 0;
  const inset = num(params.margin, 48);
  const w = stage.width - Math.abs(x) * inset * 2;
  const h = stage.height - Math.abs(y) * inset * 2;
  const unit = Math.min(Math.min(stage.width, stage.height) / 360 * num(params.scale, 1), w / 340, h / 360);
  return { unit, x: x * (w / 2 - 170 * unit), y: y * (h / 2 - 180 * unit) };
}
