// 倒计时的时间公式和每个数字的动作（纯函数，T-TPL-C076 直接测）。依据见 docs/templates/countdown.md。

/** 数字的字号：同标题命令的标题，界面像素的 4 倍 */
export const TITLE_SCALE = 4;
/** 最多从几数起 */
export const MAX_FROM = 10;
/** 数字砸下来的时长上限（秒）和起始放大倍数 */
export const SLAM_TIME = 0.22;
export const SLAM_FROM = 2.4;
/** 停留时慢慢缩到的比例、最后消失的时长上限（秒） */
export const DRIFT_TO = 0.94;
export const FADE_TIME = 0.15;
/** 最后一个词弹出来的时长（秒） */
export const POP_TIME = 0.4;
/** 方框波纹：扩散的时长（秒）、扩到的倍数、起始不透明度 */
export const RING_TIME = 0.45;
export const RING_GROW = 0.9;
export const RING_ALPHA = 0.7;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** 越过终点再回来的缓出（backOut），s 越大回弹越多 */
const backOut = (x: number, s = 1.70158) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;

export interface Schedule {
  duration: number;
  /** 第 k 个数字（显示 from − k）出现的时刻 */
  numbers: number[];
  /** 每个数字占的时长 */
  interval: number;
  /** 最后一个词出现、开始退出、退出结束的时刻 */
  finalStart: number;
  outStart: number;
  outEnd: number;
}

/**
 * 时间表：总时长 = from × interval + finalHold + outDuration。首末各让出一帧（pad）：第一个数字从 pad 开始，
 * 退出在 duration − pad 结束。所有合法参数下不超过 10 × 2 + 5 + 2 = 27 秒。
 */
export function schedule(fps: number, from: number, interval: number, finalHold: number, outDuration: number): Schedule {
  const n = Math.min(MAX_FROM, Math.max(1, Math.round(from)));
  const duration = n * interval + finalHold + outDuration;
  const pad = Math.min(1 / fps, interval / 4, outDuration / 2);
  const numbers = Array.from({ length: n }, (_, k) => pad + k * interval);
  const finalStart = pad + n * interval;
  const outEnd = duration - pad;
  const outStart = Math.min(Math.max(finalStart + 1e-4, n * interval + finalHold), outEnd - 1e-4);
  return { duration, numbers, interval, finalStart, outStart, outEnd };
}

export interface Pose {
  scale: number;
  alpha: number;
}

/**
 * 一个数字在它那一格时间里的样子（age 从它出现算起）：
 * 从 2.4 倍大砸下来（backOut，略微压过 1 再弹回），停留时慢慢缩到 0.94，最后一小段淡出并再缩一点。
 */
export function numberPose(age: number, interval: number): Pose {
  if (age < 0 || age >= interval) return { scale: 1, alpha: 0 };
  const slam = Math.min(SLAM_TIME, interval * 0.4);
  const fade = Math.min(FADE_TIME, interval * 0.3);
  if (age < slam) {
    const p = age / slam;
    return { scale: SLAM_FROM + (1 - SLAM_FROM) * backOut(p), alpha: clamp01(p * 2.5) };
  }
  const drift = 1 + (DRIFT_TO - 1) * clamp01((age - slam) / Math.max(1e-6, interval - slam));
  const left = interval - age;
  if (left < fade) {
    const q = 1 - left / fade;
    return { scale: drift * (1 - 0.15 * q), alpha: 1 - q };
  }
  return { scale: drift, alpha: 1 };
}

/**
 * 最后一个词：从小弹到 1（回弹更大的 backOut），停留时轻轻呼吸（±3%，每秒 1.5 次），
 * 退出时放大到 1.6 倍并淡出（outP 是退出的进度 0–1）。
 */
export function finalPose(age: number, outP: number): Pose {
  if (age < 0 || outP >= 1) return { scale: 1, alpha: 0 };
  const p = clamp01(age / POP_TIME);
  const pop = p >= 1 ? 1 : 0.2 + 0.8 * backOut(p, 3);
  const breathe = p >= 1 ? 1 + 0.03 * Math.sin(2 * Math.PI * 1.5 * (age - POP_TIME)) : 1;
  const o = clamp01(outP);
  return { scale: pop * breathe * (1 + 0.6 * o * o), alpha: clamp01(p * 3) * (1 - o) };
}

/** 方框波纹在数字落定（砸下来的那一下结束）时开始；最后一个词在弹出一半时开始 */
export function ringDelay(interval: number | null): number {
  return interval === null ? POP_TIME / 2 : Math.min(SLAM_TIME, interval * 0.4);
}

/** 方框波纹：从数字的外框扩散开、淡掉。返回放大倍数和不透明度（不在扩散中时不透明度为 0） */
export function ringPose(age: number): Pose {
  if (age < 0 || age >= RING_TIME) return { scale: 1, alpha: 0 };
  const p = age / RING_TIME;
  return { scale: 1 + RING_GROW * (1 - (1 - p) ** 2), alpha: RING_ALPHA * (1 - p) };
}

export interface Colors {
  /** 4 及以上 */
  high: string;
  three: string;
  two: string;
  one: string;
}

/** 数字 n 的颜色 */
export function colorFor(n: number, c: Colors): string {
  return n === 1 ? c.one : n === 2 ? c.two : n === 3 ? c.three : c.high;
}
