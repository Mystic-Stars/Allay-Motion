// 057 地图路线的纯函数部分（docs/templates/map-route.md）：路线的解析、沿路线的位置、虚线的切分、玩家标记的朝向。
// 坐标都是地图像素：内容区左上角 (0, 0)、右下角 (128, 128)，y 向下（同游戏的地图）。
import { MAP_INNER, snapRotation } from '../../_lib/src/item-map';

export interface Pt {
  x: number;
  y: number;
}

/** 默认路线（参数清洗不掉合法的值，解析不出两个点时也退回它） */
export const DEFAULT_ROUTE: readonly Pt[] = [
  { x: 18, y: 108 },
  { x: 40, y: 88 },
  { x: 34, y: 58 },
  { x: 66, y: 44 },
  { x: 94, y: 66 },
  { x: 110, y: 28 },
];

/** 最多几个点 */
export const MAX_POINTS = 32;

/** “x, y” 一行一个点（逗号、空格、分号都可以分隔），钳到内容区；少于两个点时用默认路线 */
export function parseRoute(text: string): Pt[] {
  const pts: Pt[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,，;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line);
    if (!m) continue;
    const clamp = (v: number) => Math.min(MAP_INNER, Math.max(0, v));
    pts.push({ x: clamp(Number(m[1])), y: clamp(Number(m[2])) });
    if (pts.length >= MAX_POINTS) break;
  }
  // 去掉和上一个点重合的点（长度为 0 的一段算不出方向）
  const dedup = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) > 1e-6);
  return dedup.length >= 2 ? dedup : DEFAULT_ROUTE.map((p) => ({ ...p }));
}

/** 每个点处累计的路程 */
export function cumulative(route: readonly Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < route.length; i++) out.push(out[i - 1]! + Math.hypot(route[i]!.x - route[i - 1]!.x, route[i]!.y - route[i - 1]!.y));
  return out;
}

/** 路程 s 处的位置和前进方向（度，从正上方顺时针，同游戏标记的朝向） */
export function along(route: readonly Pt[], cum: readonly number[], s: number): { x: number; y: number; heading: number } {
  const total = cum[cum.length - 1]!;
  const d = Math.min(total, Math.max(0, s));
  let i = 1;
  while (i < route.length - 1 && cum[i]! < d) i++;
  const a = route[i - 1]!;
  const b = route[i]!;
  const len = cum[i]! - cum[i - 1]!;
  const k = len > 0 ? (d - cum[i - 1]!) / len : 0;
  const heading = (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading };
}

/** 玩家标记的朝向：对齐到 16 个方向（游戏的地图标记只存 16 个方向） */
export const markerHeading = (heading: number): number => snapRotation(heading);

export interface Dash {
  /** 中心、长度、方向（度，同 heading） */
  x: number;
  y: number;
  length: number;
  heading: number;
  /** 这一划开始处的路程：玩家走过这里之后才画 */
  start: number;
}

/** 虚线：每划 dash 长、空 gap，沿路线切；跨过拐点的一划在拐点处截断 */
export function dashes(route: readonly Pt[], dash = 4, gap = 3): Dash[] {
  const cum = cumulative(route);
  const out: Dash[] = [];
  const period = dash + gap;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const s0 = cum[i - 1]!;
    const s1 = cum[i]!;
    const len = s1 - s0;
    if (len <= 0) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const heading = (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
    // 整条路线上按同一个节奏切（第一划从路程 0 起），拐点不重新起头
    let k = Math.floor(s0 / period);
    for (;;) {
      const ds = Math.max(s0, k * period);
      const de = Math.min(s1, k * period + dash);
      if (ds >= s1) break;
      if (de > ds + 1e-6) {
        const mid = (ds + de) / 2 - s0;
        out.push({ x: a.x + ux * mid, y: a.y + uy * mid, length: de - ds, heading, start: ds });
      }
      k++;
    }
  }
  return out;
}

/** 走过路程 s 时画了几划（dashes 按路程排好） */
export function dashesShown(list: readonly Dash[], s: number): number {
  let n = 0;
  while (n < list.length && list[n]!.start <= s) n++;
  return n;
}

/** 停留阶段里走路占的那一段（停留进度 0–1）：先停一下让人看清地图，走到之后再停一下 */
export const WALK = { start: 0.08, end: 0.82 } as const;

/** 停留进度 h（0–1）时走过的路程：匀速 */
export function walked(h: number, total: number): number {
  if (h <= WALK.start) return 0;
  if (h >= WALK.end) return total;
  return ((h - WALK.start) / (WALK.end - WALK.start)) * total;
}

/** 红叉到达时的一下放大（到达后 age 秒）：1.6 倍弹回 1，0.25 秒 */
export function arrivePulse(age: number): number {
  if (age <= 0) return 1;
  if (age >= 0.25) return 1;
  const k = age / 0.25;
  return 1 + 0.6 * Math.sin(Math.PI * k) * (1 - k);
}
