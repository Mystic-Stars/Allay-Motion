// C216 掉落物阵雨的参数和下落规律（docs/templates/item-rain.md）。按参考片 38 量（60 fps，468 帧；和第 0 帧做差，
// 只看形状像一件的块，逐帧按“往下挪一点后最近”配对；仓库外 scratchpad 的 rain.py、rain2.py）：
// 每件都竖直往下落，一帧约 68 像素，和大小无关（量了 1009 对，各种大小的中位数都在 67–70）；不转、不左右飘；
// 单件的长轴 150–350 像素（按原版不死图腾贴图换成图标边长 160–370）；同屏约 20 件，穿过画面约 20 帧，所以约一帧落一件；
// 第 1 帧画面上边已经有一排落了一半的，第 14 帧铺满；第 420 帧左右不再落新的，第 442 帧最后一件落出画面下边。
import type { RefSegments } from '../../_lib/src/ref-track';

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
