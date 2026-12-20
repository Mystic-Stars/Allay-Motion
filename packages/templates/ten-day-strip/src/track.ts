import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export { DAYS, stampScale } from '../../_lib/src/calendar-track';

// 帧号直接对齐 149。首尾各半帧无内容，留给最长快门的子帧。
export const SEG = { inStart: 1, inEnd: 43, outStart: 128, outEnd: 174 };
export const DELAYS = [0, 1, 3, 5, 7, 13, 20] as const;
export const FRONT = DELAYS.length - 1;
export const HEIGHT = 198;
export const AXIS = 82.67;
export const RINGS = { pitch: 21.48, halfWidth: 2.96, top: -6.55, bottom: 9.56 };

// 用纸边速度估计翻页时的纵向拖影，静止段精确退回单次采样。
export function pageTravel(f: number, index: number) {
  const start = pagePose(f - .25, index), end = pagePose(f + .25, index);
  return { height: end.height - start.height, flare: end.flare - start.flare };
}

// 同一动作在各层依次出现。量纸边而非投影下沿，快落地时按运动模糊的中心取值。
const BOTTOM: Keys = [
  [0, AXIS], [1, 85.7], [3, 90], [5, 94.5], [7, 100.5], [8, 104.4], [9, 108.7],
  [10, 113.7], [11, 119.8], [12, 126.7], [13, 134.8], [14, 144.3], [15, 155.1],
  [16, 167.3], [17, 181.8], [18, 198], [19, 216.6], [20, 237.4], [21, 259.5],
  [22, 276.4], [23, 280.7], [24, 275.5], [25, 270.3], [26, 265.9], [27, 261.9],
  [28, 258.9], [29, 256.7], [30, 255.3], [32, 254.1], [34, 253.6], [35, 254],
  [36, 254.7], [38, 257.5], [40, 261.7], [43, 268.6], [45, 272.4], [48, 276.5],
  [51, 278.6], [55, 279.9], [60, 280.67],
];
const WIDTH_RATIO: Keys = [
  [0, 1.256], [10, 1.253], [13, 1.246], [15, 1.235], [17, 1.22], [18, 1.204],
  [19, 1.186], [20, 1.16], [21, 1.12], [22, 1.061], [23, 1.004], [24, 0.972],
  [25, 0.95], [26, 0.938], [28, 0.923], [31, 0.914], [34, 0.912], [36, 0.915],
  [38, 0.923], [40, 0.933], [43, 0.95], [45, 0.961], [48, 0.976], [51, 0.987],
  [55, 0.995], [60, 1],
];
const EXIT: Keys = [
  [127, 1], [130, 0.996], [134, 0.984], [138, 0.964], [140, 0.949], [142, 0.929],
  [144, 0.906], [146, 0.877], [148, 0.844], [150, 0.807], [152, 0.763],
  [154, 0.708], [155, 0.677], [156, 0.642], [157, 0.602], [158, 0.557],
  [159, 0.505], [160, 0.439], [161, 0.355], [162, 0.228], [162.4, 0.135], [162.7, 0],
];

export function stripScale(f: number) {
  return lerpKeys(EXIT, f);
}

export function pagePose(f: number, index: number) {
  const age = f - DELAYS[index]!;
  // 下页回弹到完全被遮住后，不再把它的阴影叠在前页上。
  const next = DELAYS[index + 1];
  const visible = age > 0 && (next === undefined || f < next + 22);
  return { visible, height: lerpKeys(BOTTOM, age) - AXIS, flare: lerpKeys(WIDTH_RATIO, age) };
}

// 反解纸面着色器的透视除法。纵向缩放取投影的局部导数。
export function project(pose: ReturnType<typeof pagePose>, x: number, y: number) {
  const v = y / HEIGHT;
  const width = pose.flare / (pose.flare + (1 - pose.flare) * v);
  const height = pose.height / HEIGHT * width / pose.flare;
  return { x: x * width, y: y * height, sx: width, sy: height * width };
}

export function dayCell(index: number) {
  return { x: (index % 5 - 2) * 57.35 - 1.1, y: index < 5 ? 91.7 : 150.2 };
}
