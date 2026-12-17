// 028 时钟擦除的纯函数部分：物品的帧序列、表盘转到的角度换算成第几帧、扇形扫过的角度、各段的时刻、滴答声的时刻。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C028.clock-wipe.test.ts）。

export type DialItem = 'clock' | 'compass' | 'recovery_compass';
export const DIAL_ITEMS: readonly DialItem[] = ['clock', 'compass', 'recovery_compass'];

/** 每种物品的帧数和“指着正上方”的那一帧（对照过 26.1.2 的 items/*.json 和贴图） */
export const DIAL_FRAMES: Readonly<Record<DialItem, { count: number; up: number }>> = {
  // 时钟：minecraft:time × 64，第 0 帧是正午，太阳在表盘正上方；帧号越大表盘顺时针转得越多（第 16 帧太阳在右边、落到地平线）
  clock: { count: 64, up: 0 },
  // 指南针：minecraft:compass × 32，角度 0（目标在正前方）是第 16 帧，指针朝上；帧号越大指针顺时针转得越多（第 24 帧朝右）
  compass: { count: 32, up: 16 },
  recovery_compass: { count: 32, up: 16 },
};

/** 第 i 帧的贴图 ID：两位数，00 起 */
export function frameId(item: DialItem, i: number): string {
  return `minecraft:item/${item}_${String(i).padStart(2, '0')}`;
}

/**
 * 表盘（时钟的太阳、指南针的指针）从正上方顺时针转了 turns 圈（可以是小数、可以大于 1）时显示第几帧。
 * 游戏里按 range_dispatch 的阈值（第 k 帧从 k − 0.5 开始）取最近的一帧，所以是四舍五入；逆时针时帧号倒着走。
 */
export function dialFrame(item: DialItem, turns: number, clockwise: boolean): number {
  const { count, up } = DIAL_FRAMES[item];
  const steps = Math.floor(turns * count + 0.5);
  const k = up + (clockwise ? steps : -steps);
  return ((k % count) + count) % count;
}

/** 物品在第 k 帧时表盘指的角度（从正上方顺时针，弧度）：dialFrame 的反向，测试用 */
export function frameAngle(item: DialItem, k: number): number {
  const { count, up } = DIAL_FRAMES[item];
  return ((((k - up) % count) + count) % count) * ((2 * Math.PI) / count);
}

/** 进入阶段里物品弹出、扇形扫满各占的比例；退出阶段里擦掉、物品缩回 */
export const POP_IN: readonly [number, number] = [0, 0.2];
export const SWEEP_IN: readonly [number, number] = [0.12, 1];
export const SWEEP_OUT: readonly [number, number] = [0, 0.85];
export const POP_OUT: readonly [number, number] = [0.8, 1];

export function seg(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p >= b) return 1;
  if (p <= a) return 0;
  return (p - a) / (b - a);
}

/** 物品的大小（边长，设计单位）：舞台短边 × scale，再取成 16 的整数倍（一个贴图像素是整数个设计单位） */
export function itemSize(width: number, height: number, scale: number): number {
  const s = Math.min(width, height) * scale;
  return Math.max(16, Math.round(s / 16) * 16);
}

/**
 * 扇形：进入阶段扫过的比例 fill（0–1，从正上方开始），退出阶段擦掉的比例 erase（0–1，同样从正上方开始、同一个方向）。
 * 一个点（从正上方顺着扫的方向量的角度 a ∈ [0, 1) 圈）有颜色当且仅当 erase ≤ a < fill；fill = 1 时整圈都有。
 */
export function covered(a: number, fill: number, erase: number): boolean {
  if (fill >= 1 && erase <= 0) return true;
  return a >= erase && a < fill;
}

/** 点 (x, y)（原点在表盘中心，+y 向上）从正上方量的角度，单位是圈，[0, 1)；clockwise 为假时按逆时针量 */
export function turnOf(x: number, y: number, clockwise: boolean): number {
  let a = Math.atan2(x, y) / (2 * Math.PI);
  if (!clockwise) a = -a;
  return a - Math.floor(a);
}

/**
 * 滴答声：每扫过 1/12 圈（钟面一个“小时”）响一下，进入、退出各 12 下（不含起点）。
 * sweep 是扫过的比例随时间的函数的反函数在 j / 12 处的时刻：这里给出 j / 12 对应的阶段进度，由调用方按缓动反解。
 */
export const TICKS_PER_SWEEP = 12;

/** 单调函数 f 在 [0, 1] 上取到 y 的点（二分，f(0) ≤ y ≤ f(1)） */
export function inverse(f: (x: number) => number, y: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < y) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
