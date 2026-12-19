import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 49, outStart: 200, outEnd: 238 };

// 640 × 360。条身的深色右端、圆章半径和晶体长轴分别跟踪。
const EDGE: Keys = [
  [2, 159], [3, 161], [4, 163], [5, 173], [6, 189], [7, 207], [8, 225],
  [9, 243], [10, 260], [11, 275], [12, 288], [14, 312], [16, 332],
  [18, 349], [20, 364], [22, 377], [25, 394], [28, 408], [30, 416],
  [33, 428], [35, 434], [38, 443], [41, 450], [45, 458], [50, 466],
  [55, 472], [60, 477], [65, 479], [68, 481],
];
const BADGE: Keys = [
  [4, 0], [5, 1.5], [6, 3.2], [7, 5.6], [8, 8.6], [9, 11.5], [10, 14.1],
  [11, 16.1], [12, 18.1], [14, 21], [16, 23.1], [18, 24.8], [20, 26.1],
  [23, 27.5], [27, 28.6], [32, 29.6], [39, 30.3],
];
const ANGLE: Keys = [
  [5, -68], [7, -48.5], [9, -26], [10, -16], [11, -6.9], [12, 0],
  [13, 6], [14, 11.3], [16, 18], [18, 24.1], [21, 31.6], [25, 37.4],
  [30, 41.9], [35, 44.7], [40, 45.8],
];

// 第 49–169 帧中心行的粉色右边界（右开）。保留原片同一列停留多帧的台阶。
const FRONT = [
  190, 194, 196, 200, 205, 210, 210, 214, 219, 223, 224, 228,
  232, 236, 236, 240, 244, 247, 250, 254, 254, 258, 262, 264,
  268, 271, 271, 274, 278, 280, 284, 287, 290, 290, 294, 296,
  300, 303, 306, 310, 312, 316, 316, 319, 322, 326, 328, 332,
  336, 338, 342, 342, 344, 348, 352, 354, 358, 360, 360, 364,
  367, 370, 374, 376, 376, 380, 384, 386, 390, 392, 392, 396,
  399, 402, 402, 406, 408, 412, 412, 416, 418, 422, 422, 424,
  428, 428, 431, 431, 434, 438, 438, 440, 440, 444, 447, 447,
  450, 450, 454, 454, 456, 456, 460, 460, 460, 463, 463, 463,
  466, 466, 466, 470, 470, 470, 472, 472, 472, 472, 472, 472,
  476,
];
export const FILL_START = 190;
export const FILL_WIDTH = 286;
const TIP: Keys = FRONT.map((x, i) => [i + 49, x]);
const INVERSE: Keys = TIP.map(([f, x]) => [x, f]);
const RETURN: Keys = [
  [200, 1], [203, 0.992], [206, 0.983], [209, 0.97], [212, 0.949],
  [215, 0.928], [218, 0.895], [220, 0.87], [222, 0.84], [225, 0.79],
  [227, 0.746], [229, 0.697], [230, 0.669], [231, 0.639], [232, 0.604],
  [233, 0.568], [234, 0.525], [235, 0.48], [236, 0.429], [237, 0.366],
  [238, 0.294], [239, 0],
];

function progressAt(f: number) {
  return (lerpKeys(TIP, f) - FILL_START) / FILL_WIDTH;
}

export function barAt(f: number) {
  const scale = lerpKeys(RETURN, f);
  return {
    scale,
    centerX: 332 - 173 * scale,
    edge: lerpKeys(EDGE, f) - 159,
    radius: lerpKeys(BADGE, f),
    progress: progressAt(f),
    tilt: lerpKeys(ANGLE, f) * Math.PI / 180,
  };
}

export interface Experience { level: number; carry: number; gain: number; unit: number }
export function xpAt(f: number, { level, carry, gain, unit }: Experience) {
  const total = carry + Math.floor(gain * progressAt(f) + 1e-7);
  return { level: level + Math.floor(total / unit), remainder: total % unit };
}

// 从填充曲线反求升级时刻，供不同输出帧率的声音和读数共同使用。
export function crossings({ carry, gain, unit }: Experience) {
  const frames: number[] = [];
  for (let i = unit - carry % unit; i <= gain; i += unit) {
    frames.push(lerpKeys(INVERSE, FILL_START + i * FILL_WIDTH / gain));
  }
  return frames;
}

const LETTER_CENTER: Keys = [
  [2, 189], [4, 182], [5, 178], [7, 168.5], [9, 160], [11, 154],
  [13, 151], [15, 150], [17, 150.5], [21, 153], [26, 155.5],
  [30, 156.5], [36, 155.9], [41, 155.3],
];
const LETTER_SIZE: Keys = [
  [2, 0], [3, 0.09], [5, 0.35], [7, 0.64], [9, 0.93], [11, 1.06],
  [15, 1.17], [18, 1.13], [24, 1.02], [30, 0.98], [39, 1],
];
export const LETTER_PEAK = Math.max(...LETTER_SIZE.map(([, scale]) => scale));

// 标题逐字从下方弹起，长标题压缩错峰间隔，给填充动作让出时间。
export function letterAt(f: number, index: number, length: number) {
  const age = f - index * Math.min(3, 14 / Math.max(1, length - 1));
  return { y: lerpKeys(LETTER_CENTER, age), scale: lerpKeys(LETTER_SIZE, age) };
}
