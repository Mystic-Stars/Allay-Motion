// C163 状态到期牌的节奏和排布（docs/templates/effect-expiry.md）。按参考片 115 的帧号逐帧量（60 fps，192 帧）：
// 物品栏里那种状态效果条（九宫格底板，1400 × 320 像素，画面正中）从中心放大弹出，第 13 帧略过头（1.028 倍），第 23 帧落定；
// 第 157 帧起先胀一点（1.026 倍），第 168 帧起缩回中心，第 177 帧没了。
// 计时从第 12 帧的 0:00 一直往上走，第 171 帧到 59:56（每帧约 22.6 秒）。
// 量法：每帧和第 0 帧做差求包围盒，取有差像素数的平方根作缩放；行列像素段量底板、图标和文字的位置；计时逐帧读。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 0.5, inEnd: 23, outStart: 154, outEnd: 177 };

/** 底板（像素 / 1080）：一个界面像素 10，九宫格贴图 32 × 32、边 4 */
export const UNIT = 10;
export const PANEL_W = 1400;
export const PANEL_H = 320;
/** 图标：左边距底板左缘 81，边长 185，竖直居中 */
export const ICON_LEFT = 81;
export const ICON_SIZE = 185;
/** 文字：一个字体像素 10.4；左缘距底板左缘 308，名称的字顶距底板顶 62，计时的字顶 173 */
export const FONT_PX = 10.4;
export const TEXT_LEFT = 308;
export const NAME_TOP = 62;
export const TIME_TOP = 173;

/** 缩放（有差像素数的平方根，相对停住时） */
const SCALE_KEYS: Keys = [
  [0.5, 0], [1, 0.012], [2, 0.035], [3, 0.072], [4, 0.135], [5, 0.238], [6, 0.413], [7, 0.65], [8, 0.823], [9, 0.925],
  [10, 0.98], [11, 1.011], [12, 1.024], [13, 1.028], [14, 1.028], [15, 1.024], [16, 1.013], [17, 1.003], [18, 0.998], [23, 1],
  [154, 1], [157, 1], [158, 1.018], [159, 1.023], [161, 1.025], [163, 1.026], [165, 1.026], [166, 1.025], [167, 1.02],
  [168, 0.998], [169, 0.977], [170, 0.937], [171, 0.883], [172, 0.81], [173, 0.693], [174, 0.495], [175, 0.174], [176, 0.028],
  [177, 0],
];
/** 计时：第 12 帧起点，第 171.2 帧到终点（参考片 0:00 → 60:00） */
const TIME_FROM_FRAME = 12;
const TIME_TO_FRAME = 171.2;

export interface ExpiryPose {
  visible: boolean;
  scale: number;
  /** 显示的秒数（整数） */
  seconds: number;
}

/** t 时刻的样子；from、to 是计时的起止（秒） */
export function poseAt(t: number, win: Windows, from: number, to: number): ExpiryPose {
  const hidden: ExpiryPose = { visible: false, scale: 0, seconds: from };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  const scale = lerpKeys(SCALE_KEYS, f);
  const u = Math.min(1, Math.max(0, (f - TIME_FROM_FRAME) / (TIME_TO_FRAME - TIME_FROM_FRAME)));
  return { visible: scale > 0, scale, seconds: Math.floor(from + (to - from) * u + 1e-6) };
}

/** 游戏的时长写法：不到一小时 m:ss，满一小时 h:mm:ss */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
