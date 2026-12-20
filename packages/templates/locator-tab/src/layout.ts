// C206。坐标按 640×360 左上原点量取，标点单独按 1920×1080 拟合。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

const SEG: RefSegments = { inStart: 1, inEnd: 40, outStart: 184, outEnd: 212 };
const SWITCH = 72;
const FIGURE_X: Keys = [
  [7, 325], [10, 323], [14, 322], [18, 323.5], [25, 321.5], [33, 320.5],
  [40, 322], [50, 324.5], [60, 326], [71, 327.5],
];
const HEAD_TOP: Keys = [
  [7, 345], [8, 328], [9, 313], [10, 300], [11, 287], [12, 275], [14, 254],
  [16, 237], [18, 221], [20, 207], [22, 195], [24, 183], [27, 168], [30, 155],
  [33, 144], [36, 135], [40, 124], [45, 113], [50, 104], [55, 98], [60, 93],
  [65, 90], [71, 87],
];

// 切换后有一次反向回摆，停留尾段先左下再右上。
const EGG_X: Keys = [
  [72, 321.3], [76, 320.8], [80, 319.8], [82, 317], [83, 317.5], [84, 318.8],
  [95, 319.9], [100, 319.7], [110, 318.2], [125, 315.3], [136, 313.8],
  [150, 313.9], [155, 313.8], [160, 312.9], [166, 312.6], [175, 313.2],
  [180, 314.7], [184, 315.9], [191, 319.5],
];
const EGG_Y: Keys = [
  [72, 180.5], [76, 181.7], [80, 179], [85, 177.5], [90, 176.5], [100, 174.5],
  [106, 174.3], [112, 174.8], [120, 176.5], [130, 179.5], [145, 184.5],
  [155, 186.6], [165, 188], [170, 188], [175, 187.5], [185, 185.5], [191, 184],
];
const EGG_TILT: Keys = [
  [72, 2.6], [73, 1.15], [74, -0.78], [75, -2.24], [76, -3.1], [77, -2.19],
  [78, -0.52], [80, 1.67], [82, 0.37], [84, -0.52], [86, -0.8], [191, -0.75],
];

// 以三根黑色外框的中心为旋转原点。起转的三帧还在人物头侧。
const MARK_X: Keys = [
  [69, 1091], [70, 1097], [71, 1101], [72, 1103], [73, 1098], [75, 1086],
  [76, 1083], [79, 1091], [80, 1091], [81, 1085], [82, 1078], [84, 1080],
  [90, 1082.5], [100, 1083.5], [110, 1080], [120, 1074], [130, 1069],
  [140, 1064.5], [150, 1066], [165, 1062], [172, 1063], [180, 1068], [191, 1081],
];
const MARK_Y: Keys = [
  [69, 406], [71, 403], [72, 400], [74, 390], [76, 382], [80, 384], [82, 379],
  [84, 374], [90, 371], [100, 369], [110, 372], [120, 378], [130, 388],
  [140, 399], [150, 407], [160, 410], [170, 411], [180, 408], [184, 404], [191, 397],
];
const MARK_TILT: Keys = [
  [69, 115.6], [70, 102], [71, 87], [72, 74.6], [73, 62.2], [74, 52.2], [75, 43.4],
  [76, 36], [77, 32.2], [80, 24.4], [81, 21.4], [83, 16.6], [85, 13.8], [90, 11.8],
  [100, 11.4], [110, 10.6], [120, 10.8], [140, 9.4], [160, 9.2], [180, 9.8], [191, 11],
];
const MARK_IN: Keys = [[68.5, 0], [69, 0.25], [70, 0.49], [71, 0.72], [72, 0.8], [74, 0.94], [77, 1]];
const FADE: Keys = [
  [171, 1], [176, 0.989], [180, 0.962], [182, 0.935], [184, 0.9], [185, 0.87],
  [186, 0.838], [187, 0.785], [188, 0.717], [189, 0.608], [190, 0.418], [191, 0.188], [191.5, 0],
];

export function poseAt(t: number, win: Windows) {
  // 消除秒与帧互换后整帧处的浮点尾差，保留实际的子帧位置。
  const frame = refFrameAt(t, win, SEG);
  const f = Math.abs(frame - Math.round(frame)) < 1e-9 ? Math.round(frame) : frame;
  const visible = t > win.in.start && t < win.out.end && f >= 6.5 && f < 191.5;
  const phase = !visible ? 'none' : f < SWITCH - 0.5 ? 'figure' : 'egg';
  const opacity = visible ? lerpKeys(FADE, f) : 0;
  return {
    phase,
    figureX: lerpKeys(FIGURE_X, f),
    headTop: lerpKeys(HEAD_TOP, f),
    eggX: lerpKeys(EGG_X, f),
    eggY: lerpKeys(EGG_Y, f),
    eggTilt: lerpKeys(EGG_TILT, f),
    markX: lerpKeys(MARK_X, f),
    markY: lerpKeys(MARK_Y, f),
    markTilt: lerpKeys(MARK_TILT, f),
    markOpacity: opacity * lerpKeys(MARK_IN, f),
    markBlur: Math.max(0, Math.min(4, (80 - f) / 2)),
    opacity,
  };
}

export const switchAt = (win: Windows): number => timeAtRef(SWITCH, win, SEG);
export const appearAt = (win: Windows): number => timeAtRef(7, win, SEG);

// f40、60 和 71 的默认实边较外套几何框窄 9 px、矮 8 px，顶部透明格约占 6 px。
export function figureFit(standard: boolean) {
  return standard ? { width: 534, height: 579, lift: 6 } : { width: 510, height: 555, lift: 0 };
}
