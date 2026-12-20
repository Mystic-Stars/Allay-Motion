// C163。参考片 115 在 f177 已经退净，仍保留到 f191 的空尾。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 23, outStart: 154, outEnd: 190 };
export const UNIT = 10;
export const PANEL_W = 1400;
export const PANEL_H = 320;
// 原版幸运图标本身四周留有空白。实拍墨迹 55 × 56，放大到 60 × 60，中心不动。
export const ICON_LEFT = 72;
export const ICON_SIZE = 200;
export const FONT_PX = 10.5;
export const FONT_Y = 11;
export const TEXT_LEFT = 309.5;
export const NAME_TOP = 64;
export const TIME_TOP = 171.4;

// 在底板的左右黑边量两个过渡位置，避开有投影和水印的外缘。
const SCALE_KEYS: Keys = [
  [1, 0], [2, .025], [3, .06], [4, .12], [5, .218], [6, .391], [7, .626], [8, .814],
  [9, .925], [10, .985], [11, 1.018], [12, 1.032], [13, 1.035], [14, 1.034],
  [15, 1.028], [16, 1.018], [17, 1.011], [18, 1.007], [19, 1.004], [20, 1.002],
  [21, 1.001], [23, 1], [154, 1], [155, 1.001], [156, 1.003], [157, 1.008],
  [158, 1.018], [159, 1.025], [160, 1.03], [161, 1.033], [162, 1.034], [163, 1.035],
  [165, 1.035], [166, 1.031], [167, 1.022], [168, 1.007], [169, .981], [170, .941],
  [171, .887], [172, .808], [173, .679], [174, .455], [175, .155], [176, .018], [177, 0],
];
const TIME_FROM_FRAME = 12;
const TIME_TO_FRAME = 172;

export interface ExpiryPose {
  visible: boolean;
  scale: number;
  seconds: number;
}

export function poseAt(t: number, win: Windows, from: number, to: number): ExpiryPose {
  if (t <= win.in.start || t >= win.out.end) return { visible: false, scale: 0, seconds: from };
  const f = refFrameAt(t, win, SEG);
  const scale = lerpKeys(SCALE_KEYS, f);
  const u = Math.min(1, Math.max(0, (f - TIME_FROM_FRAME) / (TIME_TO_FRAME - TIME_FROM_FRAME)));
  return { visible: scale > 0, scale, seconds: Math.floor(from + (to - from) * u + 1e-6) };
}

/** 游戏的时长写法：不到一小时 m:ss，满一小时 h:mm:ss。 */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// 分栏动效里每滚动六分钟，秒栏走一圈；两栏在终点重新对齐。原片的半秒舍入有五处向下。
const lowerTies = new Set([14, 18, 22, 138, 146]);
export function rollingTime(frame: number, from: number, to: number) {
  const f = Math.max(TIME_FROM_FRAME, Math.min(TIME_TO_FRAME, Math.round(frame)));
  const u = (f - TIME_FROM_FRAME) / (TIME_TO_FRAME - TIME_FROM_FRAME);
  const minutes = Math.floor((from + (to - from) * u) / 60 + 1e-7);
  const spins = Math.trunc((to - from) / 360);
  const distance = spins * 60 + to % 60 - from % 60;
  const seconds = Math.round(from % 60 + distance * u - (lowerTies.has(f) ? 1e-7 : 0));
  return `${minutes}:${String((seconds % 60 + 60) % 60).padStart(2, '0')}`;
}
