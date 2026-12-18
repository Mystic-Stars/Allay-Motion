// 064 喷溅药水：抛出去的路线、碎瓶后的药水粒子、画面边缘染色的强弱、滞留药水的云。不依赖 ctx 的纯函数，验收测试直接导入。
// 游戏里的数值（碎瓶时 8 个物品碎片、100 个药水粒子、粒子按 d ∈ [0, 4) 往外飞）凭记忆，见 docs/templates/splash-potion.md 第 3 节。

export type ThrowFrom = 'viewer' | 'left' | 'right';
export const THROW_FROM: readonly ThrowFrom[] = ['viewer', 'left', 'right'];

export interface ThrowSetup {
  from: ThrowFrom;
  /** 落点（舞台坐标） */
  tx: number;
  ty: number;
  /** 舞台宽高 */
  width: number;
  height: number;
  /** 瓶子落地时的边长（设计单位） */
  size: number;
}

/** 从镜头前抛出时，瓶子一开始是落地时的几倍大（近大远小） */
export const VIEWER_START_SCALE = 2.4;

/**
 * 瓶子在抛出阶段进度 p（0–1）时的位置和放大倍数：[x, y, scale]。
 * 从镜头前（viewer）抛出：从画面下方外面、比落地时大 2.4 倍的地方出发，一路变小，划一道弧落到落点；
 * 从左、右抛出：从画面侧边外面出发，大小不变。p = 0 时整个瓶子在画面外，p = 1 时正好在落点。
 * 结果写进 out（update 里每帧调用，不建新数组）。
 */
export function throwPath(p: number, s: ThrowSetup, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const k = Math.min(1, Math.max(0, p));
  let sx: number;
  let sy: number;
  let s0: number;
  let arc: number;
  if (s.from === 'viewer') {
    s0 = VIEWER_START_SCALE;
    sx = s.tx * 0.3;
    sy = -s.height / 2 - s.size * s0 * 0.6;
    arc = s.height * 0.35;
  } else {
    s0 = 1;
    sx = (s.from === 'left' ? -1 : 1) * (s.width / 2 + s.size * 0.6);
    sy = s.ty - s.height * 0.1;
    arc = s.height * 0.3;
  }
  // 写成 a(1 − k) + b·k：k = 1 时精确落在落点
  const x = sx * (1 - k) + s.tx * k;
  const y = sy * (1 - k) + s.ty * k + arc * 4 * k * (1 - k);
  // 远近：按 1/scale 线性变（透视下的大小），起点 s0、终点 1
  out[0] = x;
  out[1] = y;
  out[2] = 1 / (1 / s0 + (1 - 1 / s0) * k);
  return out;
}

/** 药水粒子（效果漩涡）的阻力（每秒）：一开始飞得快、很快慢下来 */
export const SWIRL_DRAG = 3;

/**
 * 药水粒子在出生后 s 秒的位移（舞台坐标）：初速度 (vx, vy) 在阻力 k 下的闭式，再加匀速上升 rise。
 * 着色器里是同一个式子（index.ts 的 SWIRL_MOTION）。
 */
export function swirlOffset(s: number, vx: number, vy: number, rise: number, k = SWIRL_DRAG): [number, number] {
  const e = k > 1e-4 ? (1 - Math.exp(-k * s)) / k : s;
  return [vx * e, vy * e + rise * s];
}

/** 地面看上去的扁度：水平方向的圆投影到画面上是一个扁椭圆 */
export const GROUND_SQUASH = 0.35;

/**
 * 一个药水粒子的初速度：方向 a（弧度）、游戏里的 d / 4（u ∈ [0, 1)），最后停在落点外 u × R 的地方（在地面上，竖直方向压扁）。
 */
export function swirlVelocity(a: number, u: number, R: number, k = SWIRL_DRAG): [number, number] {
  const r = u * R * k;
  return [Math.cos(a) * r, Math.sin(a) * r * GROUND_SQUASH];
}

/** 药水粒子的寿命（秒）：游戏里 8 / (随机 × 0.8 + 0.2) 刻，截到 2 秒 */
export function swirlLife(r: number): number {
  return Math.min(2, 8 / (r * 0.8 + 0.2) / 20);
}

/** 染色升到最强用的时间（秒） */
export const TINT_RISE = 0.12;

/**
 * 画面边缘染色的强弱（0–1）：碎瓶时 0.12 秒升到 1，碎裂那一段里慢慢降到 0.5，褪去那一段降到 0。
 * t ≤ breakAt 时 0，t ≥ outEnd 时 0。
 */
export function tintEnvelope(t: number, breakAt: number, outStart: number, outEnd: number): number {
  if (t <= breakAt || t >= outEnd) return 0;
  const up = Math.min(1, (t - breakAt) / TINT_RISE);
  const holdP = outStart > breakAt ? Math.min(1, Math.max(0, (t - breakAt) / (outStart - breakAt))) : 1;
  const outP = outEnd > outStart ? Math.min(1, Math.max(0, (t - outStart) / (outEnd - outStart))) : 1;
  return up * (1 - 0.5 * holdP) * (1 - outP);
}

/** 滞留药水的云在碎瓶后 x（0–1，占到结束的比例）时的半径（相对一开始的）：游戏里云每刻缩一点 */
export function cloudRadius(x: number): number {
  return 1 - 0.35 * Math.min(1, Math.max(0, x));
}

/** 原版药水的颜色（1.19.4 起的新配色，凭记忆），预设用 */
export const POTION_COLORS: Readonly<Record<string, string>> = {
  healing: '#F82423',
  harming: '#A9656A',
  swiftness: '#33EBFF',
  slowness: '#8BAFE0',
  poison: '#87A363',
  regeneration: '#CD5CAB',
  strength: '#FFC700',
  invisibility: '#F6F6F6',
  fireResistance: '#FF9900',
  weakness: '#484D48',
};
