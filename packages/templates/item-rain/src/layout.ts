// C216 逐件运动用 360 高的屏幕坐标。旧版分层随机函数仍用于密度超过 1 时的新增物品。
import type { RefSegments } from '../../_lib/src/ref-track';
import { FLIGHTS, type Flight } from './flights';

export const SEG: RefSegments = { inStart: 0.5, inEnd: 14, outStart: 420, outEnd: 442.5 };

export const RAIN = {
  /** 下落速度（参考片像素 / 秒） */
  speed: 68 * 60,
  /** 每秒落几件 */
  rate: 60,
  /** 图标边长范围（参考片像素） */
  sizeMin: 160,
  sizeMax: 370,
  /** 开始前已经落了多久（秒）：第一帧画面上边就有落了一半的 */
  preroll: 4 / 60,
} as const;

/** 一件：开始落的时刻（秒，从雨开始算）、横坐标（0–1）、图标边长（参考片像素）、刚好在画面上边外的起点 */
export interface Drop {
  start: number;
  x: number;
  size: number;
}

/**
 * 按时间均匀分层排开：第 i 件在 [i, i + 1) 个间隔里随机一刻开始落（间隔 = 1 / rate），这样同时在画面里的件数有上限，
 * 可以用一个固定大小的池子轮流用（第 i 件用池子的 i % pool 号）
 */
export function makeDrops(next: () => number, rate: number, spawnFor: number, preroll: number): Drop[] {
  const out: Drop[] = [];
  const n = Math.max(0, Math.ceil((spawnFor + preroll) * rate));
  for (let i = 0; i < n; i++) {
    out.push({ start: (i + next()) / rate - preroll, x: next(), size: RAIN.sizeMin + next() * (RAIN.sizeMax - RAIN.sizeMin) });
  }
  return out;
}

/** 雨开始后 τ 秒时这一件的中心 y（参考片像素，向下），speed 是参考片像素 / 秒；还没开始落时为 null */
export function dropY(d: Drop, tau: number, speed: number): number | null {
  if (tau < d.start) return null;
  return -d.size / 2 + (tau - d.start) * speed;
}

/** 一件从画面上边外落到完全出画面下边要多久（秒） */
export function fallTime(size: number, speed: number): number {
  return (1080 + size) / speed;
}

// 标准演示使用实测轨迹。时钟按段伸缩，首帧的最晚子帧仍是透明的，第一张完整画面在第 1 帧。
export const TAIL = 0.3823333333333333;

export function rainTiming(fps: number, enter: number, hold: number, leave: number, tail: number) {
  const end = enter + hold + leave;
  const first = Math.min(0.5 / fps, enter / 2);
  const last = end - Math.min(1 / fps, leave / 2);
  // 默认三段的真实秒数，避免把 0.5 帧的余量再扣一次。
  return {
    duration: end + tail,
    frame(t: number) {
      if (t <= first || t >= last) return null;
      if (t <= enter) return t / enter * 14.52;
      if (t <= enter + hold) return 14.52 + (t - enter) / hold * 406.02;
      return 420.54 + (t - enter - hold) / (last - enter - hold) * 22.52;
    },
  };
}

export function arrangeRain(density: number, next: () => number): Flight[] {
  if (density <= 1) return FLIGHTS.filter((_, i) => Math.ceil((i + 1) * density) > Math.ceil(i * density));
  const added = makeDrops(next, RAIN.rate * (density - 1), 7, RAIN.preroll);
  const extra = added.map((drop, i): Flight => [
    drop.start * 60 + 10, drop.x * 640, drop.size / 3, RAIN.speed / 180, 0.305, FLIGHTS.length + i,
  ]);
  return [...FLIGHTS, ...extra].sort((a, b) => a[0] - b[0]);
}

// 实测单件横移量与离中线的距离相关，大小每帧约增加 0.3%。竖直方向的二次项逐件拟合。
export function flightPose(track: Flight, frame: number, speed: number, scale: number) {
  const [cross, x, side, v, a, depth, opacity = 1] = track;
  const t = (frame - cross) * speed;
  if (t < -16 || t > 16) return null;
  const size = side * scale * (1 + 0.003 * t);
  const y = 180 + t * (v + a * t);
  if (y + size * 0.65 <= 0 || y - size * 0.65 >= 360) return null;
  return { x: x + t * (0.000395 * (x - 320) + 0.0069), y, size, depth, opacity };
}

// 用运动区间的最大重叠数分配对象。轨迹经过中线的时刻已排序，无需给每件都建网格。
export function rainCapacity(tracks: readonly Flight[], speed: number): number {
  let first = 0;
  let count = 0;
  for (let i = 0; i < tracks.length; i++) {
    while ((tracks[i]![0] - tracks[first]![0]) * speed > 32) first++;
    count = Math.max(count, i - first + 1);
  }
  return count;
}

export function rainAt(tracks: readonly Flight[], frame: number | null, speed: number, scale: number) {
  const poses: NonNullable<ReturnType<typeof flightPose>>[] = [];
  if (frame === null || frame >= 442.5) return poses;
  for (const track of tracks) {
    if (track[0] > frame + 16 / speed) break;
    if (track[0] < frame - 16 / speed) continue;
    const pose = flightPose(track, frame, speed, scale);
    if (pose) poses.push(pose);
  }
  return poses.sort((a, b) => a.depth - b.depth);
}
