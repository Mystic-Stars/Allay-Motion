import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

// C195，参考片 179，60 fps。0 和 419 是 overlayWindows 留出的首末帧。
export const SEG = { inStart: 1, inEnd: 38, outStart: 401, outEnd: 418 };
export const CUES = [15] as const;
export const LANES = 6;

/** 短句保持设计字号，长句缩小到安全宽度。空行不占字框。 */
export function lineWidth(measured: number, targetHeight = 80, inkHeight = 80) {
  return Math.min(540, targetHeight * measured / Math.max(1, inkHeight));
}

function ramp(f: number, a: number, b: number) {
  const t = Math.min(1, Math.max(0, (f - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const pulse = (f: number, center: number, width: number) => 1 - ramp(Math.abs(f - center), 0, width);

// 用字面亮区配准。每个字从下方同一水平线弹起，达到峰值后有两次可见回摆。
const bounce: Keys = [
  [2, .2], [3, .303], [4, .41], [5, .529], [6, .651], [7, .772], [8, .886], [9, .985],
  [10, 1.069], [11, 1.137], [12, 1.188], [13, 1.223], [14, 1.242], [15, 1.248],
  [16, 1.243], [17, 1.227], [18, 1.203], [19, 1.173], [21, 1.106], [23, 1.04],
  [25, .985], [27, .949], [29, .932], [30, .93], [33, .943], [36, .971], [39, .998],
  [42, 1.015], [45, 1.021], [48, 1.018], [51, 1.009], [55, .999], [60, .9945],
  [64, .9965], [68, .999], [73, 1.002], [80, 1], [86, 1],
];

// 入镜时各字并非等距平移。记录相对于各自静止中心的横向摆幅，单位为设计像素。
const sway = [
  [3, 4.3, 2, 0, 0, 0, 0], [4, 4.9, 2.1, 0, 0, 0, 0], [5, 7.8, 5, 0, 0, 0, 0],
  [6, 12.8, 10.8, 1.8, 0, 0, 0], [7, 20.8, 18.9, 10.3, 0, 0, 0],
  [8, 23, 21.6, 14.1, .9, 0, 0], [9, 19.9, 19.2, 13.6, 2.1, 0, 0],
  [10, 13.4, 12.8, 9.2, -.3, -.2, 0], [11, 5.6, 5.4, 3.7, -3.7, -3.7, 0],
  [12, -.2, -.1, -.3, -5.5, -5.9, -9.9], [13, -3.7, -3.3, -2.1, -5.4, -6, -9.1],
  [14, -5.2, -4.5, -2.2, -3.6, -4.3, -6.7], [15, -5.3, -4.5, -1.2, -1, -1.8, -3.3],
  [16, -4.9, -4, -.2, 1.4, .6, -.3], [17, -5, -4.1, -.1, 2.6, 1.8, 1.7],
  [18, -6.1, -5.3, -1.3, 2.3, 1.6, 2], [20, -7.7, -7.1, -3.4, 1, .3, 1.6],
  [22, -6.9, -6.5, -3.6, .1, 0, 1.7], [24, -4.9, -4.7, -3, .1, 0, 1.7],
  [27, -2.1, -2.2, -2, -.8, -.4, .7], [30, 0, -.2, -1.1, -1.3, -.8, -.4],
  [33, 1.1, .8, -.4, -1.4, -1.1, -1.3], [36, 1.3, 1.1, .2, -1.1, -.9, -1.3],
  [40, .9, .8, .5, -.3, -.2, -.7], [44, .2, .2, .4, .3, .2, 0],
  [48, -.3, -.2, .2, .4, .4, .4], [52, -.4, -.4, -.1, .2, .2, .3],
  [56, -.2, -.2, -.1, 0, .1, .2], [60, 0, 0, -.1, -.1, -.1, 0], [70, 0, 0, 0, 0, 0, 0],
] as const;
const offsets = Array.from({ length: LANES }, (_, i): Keys => sway.map(row => [row[0], row[i + 1]!]));
const onset = [3, 4, 6, 8, 10, 12] as const;
const lift: Keys = [
  [3, 2], [4, -2], [5, -8.5], [6, -14.5], [7, -17.2], [8, -15], [9, -11.6],
  [10, -8.4], [11, -7.1], [12, -5.6], [13, -2.5], [14, .4], [15, 1.8], [16, 1.8],
  [17, .5], [18, -1], [19, -2], [20, -2.2], [22, -1.7], [24, -1.2], [27, 0],
  [29, .5], [36, .1], [42, 0],
];

// 底带前缘在 y=98–255 的半高位置及其运动模糊半宽。开场已是完整带高。
const wipe: Keys = [
  [2, 658], [3, 634], [4, 604], [5, 553], [6, 463], [7, 354], [8, 265],
  [9, 189], [10, 134], [11, 93], [12, 52], [13, 18], [14, -13], [15, -34],
];
const feather: Keys = [
  [2, 8], [3, 8], [4, 15], [5, 18], [6, 33], [7, 40], [8, 34], [9, 27],
  [10, 20], [11, 17], [12, 14], [13, 11], [14, 9],
];

export function sample(frame: number, width = 0) {
  const whole = Math.round(frame);
  const f = Math.abs(frame - whole) < 1e-9 ? whole : frame;
  const rise = ramp(f, 2, 15);
  const tear = pulse(f, 9, 6) - pulse(f, 22, 6) + pulse(f, 407, 5);
  // 保留整行排版的安全缩放上限。逐字弹起只在各自的轴心处放大。
  const overshoot = Math.min(.17, 580 / Math.max(1, width) - 1);
  const scale = 1 + overshoot * pulse(f, 20, 15);
  const fade = Math.min(1, Math.max(0, (416 - f) / 15));
  const shift = lerpKeys(lift, f);
  return {
    f, rise, tear, scale, fade, shift, drift: f / 48,
    front: lerpKeys(wipe, f), feather: lerpKeys(feather, f),
  };
}

export function glyphPose(state: ReturnType<typeof sample>, lane: number, fit: number) {
  const local = state.f - 1.817 * lane;
  // 首个可读帧依次为 3、4、6、8、10、12。子帧仍随连续时间求值。
  const first = onset[lane]!;
  const alpha = ramp(state.f, first - .75, first);
  const zoom = lerpKeys(bounce, local);
  const dx = lerpKeys(offsets[lane]!, state.f) * fit;
  const dy = (78.7 * (1 - zoom) + state.shift) * fit;
  return { dx, dy, zoom, alpha };
}
