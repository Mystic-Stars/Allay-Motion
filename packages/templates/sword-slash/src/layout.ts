// 020 剑斩的纯函数部分（docs/templates/sword-slash.md）：斩线坐标系里剑、色板、横扫粒子的位置。
// 斩线坐标系：原点在画面中心，x 沿斩线（剑挥过去的方向），y 垂直于斩线；整组按 angle 转到舞台上。
// 画面上每一点在这个坐标系里都落在半径 D（半条对角线）的圆里，所以“超出 D 就在画外”对任何角度都成立。

/** 半条对角线：画面任意一点到中心的最远距离 */
export const halfDiagonal = (w: number, h: number): number => Math.hypot(w, h) / 2;

/** 进入阶段里剑挥过的那一段（进入进度 0–1 的区间） */
export const SWING = { start: 0, end: 0.55 } as const;
/** 进入阶段里两块色板合上的那一段 */
export const CLOSE = { start: 0.3, end: 1 } as const;
/** 退出阶段里先错开 offset 的那一段，之后两块板加速滑走 */
export const SLIP = { end: 0.28, slideStart: 0.22 } as const;

const seg = (p: number, a: number, b: number): number => (p <= a ? 0 : p >= b ? 1 : (p - a) / (b - a));
const cubicOut = (x: number): number => 1 - Math.pow(1 - x, 3);
const quadIn = (x: number): number => x * x;
const smooth = (x: number): number => x * x * (3 - 2 * x);

/** 剑的大小（物品的高度，设计单位）：短边的 0.42 */
export const swordSize = (w: number, h: number): number => 0.42 * Math.min(w, h);

/**
 * 进入进度 p 时剑的中心沿斩线的位置：从画外 −(D + S) 挥到另一边画外 D + S，先快后慢（挥砍）。
 * 挥过的那段之外返回 null（剑不显示）
 */
export function swordX(p: number, d: number, size: number): number | null {
  if (p <= SWING.start || p >= SWING.end) return null;
  const k = cubicOut(seg(p, SWING.start, SWING.end));
  return -(d + size) + k * 2 * (d + size);
}

/** 剑在挥砍中的转角（剑身相对“垂直于斩线”的偏角，度）：从向后 40° 挥到向前 25° */
export function swordSwing(p: number): number {
  const k = seg(p, SWING.start, SWING.end);
  return 40 - 65 * smooth(k);
}

/** 剑身方向角（斩线坐标系里，度）对应的物品旋转：原版剑的贴图剑身朝右上 45° */
export const swordRotation = (bladeDeg: number): number => bladeDeg - 45;

/** 剑经过斩线上 x 处的进入进度（横扫粒子的出生、音效的时刻）；x 超出挥砍范围时钳到两端 */
export function passProgress(x: number, d: number, size: number): number {
  const u = Math.min(1, Math.max(0, (x + d + size) / (2 * (d + size))));
  // cubicOut 的反函数
  const k = 1 - Math.cbrt(1 - u);
  return SWING.start + k * (SWING.end - SWING.start);
}

/** 两块色板合上的进度（0 张开在画外，1 在斩线上合拢）；ease 是用户选的缓动 */
export function closing(p: number, ease: (x: number) => number): number {
  const k = seg(p, CLOSE.start, CLOSE.end);
  return k <= 0 ? 0 : k >= 1 ? 1 : ease(k);
}

/**
 * 色板离斩线的距离：closing = 0 时在 D + margin（整块在画外），1 时为 0。
 * 上面一块占 y ∈ [gap, gap + D + margin]，下面一块对称
 */
export const plateGap = (c: number, d: number, margin: number): number => (1 - c) * (d + margin);

/**
 * 退出进度 q 时两块板沿斩线错开的距离（上面一块 +x，下面一块 −x）：
 * 先在 SLIP.end 之前错开 offset（像刚被斩开、滑了一下），再从 slideStart 起加速滑出 travel（滑到画外）
 */
export function shear(q: number, offset: number, travel: number): number {
  if (q <= 0) return 0;
  if (q >= 1) return offset + travel;
  return offset * smooth(seg(q, 0, SLIP.end)) + travel * quadIn(seg(q, SLIP.slideStart, 1));
}

/** 色板沿斩线的长度：中心对着画面中心时两端都在画外，滑走 travel 之后整块出画 */
export const plateLength = (d: number, margin: number): number => 2 * (d + margin);
/** 滑走的距离：板长的一半（halfLength）+ D，再多一点余量：滑完时板的近端在画外 */
export const slideTravel = (halfLength: number, d: number, margin: number): number => halfLength + d + margin;

/** 横扫粒子：沿斩线均匀摆 n 个，第 i 个的 x；两端各留半个间距 */
export function sweepXs(n: number, d: number): number[] {
  const span = 1.6 * d;
  return Array.from({ length: n }, (_, i) => -span / 2 + ((i + 0.5) * span) / n);
}

/** 横扫粒子的帧数和寿命（游戏里 SweepAttackParticle 4 刻、8 帧按年龄播：凭记忆） */
export const SWEEP_FRAMES = 8;
export const SWEEP_LIFE = 0.2;

/** 年龄 age（秒）时的帧号；没出生或已经消失时 −1 */
export function sweepFrame(age: number, life = SWEEP_LIFE): number {
  if (age < 0 || age >= life) return -1;
  return Math.min(SWEEP_FRAMES - 1, Math.floor((age / life) * SWEEP_FRAMES));
}

/** 横扫粒子的大小（设计单位，正方形边长）：短边的 0.34 */
export const sweepSize = (w: number, h: number): number => 0.34 * Math.min(w, h);
