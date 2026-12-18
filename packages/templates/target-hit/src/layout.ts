// 032 正中靶心的纯函数部分：命中位置（几环）、红石信号强度、箭的飞行轨迹和朝向、插上后的颤动、各支箭的时刻。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C032.target-hit.test.ts）。依据见 docs/templates/target-hit.md。

export type From = 'left' | 'right' | 'top';
export const FROMS: readonly From[] = ['right', 'left', 'top'];
export const fromOf = (v: unknown): From => (FROMS.includes(v as From) ? (v as From) : 'right');

/** scale = 1 时标靶的边长：舞台短边的 28% */
export const BLOCK_SHARE = 0.28;
/** 箭的模型：一个模型单位 = 0.05625 格；箭身 x ∈ [−12, 4]（模型 [−8, 8] 再往后挪 4），箭头朝 +x，插进去 4 个单位 */
export const ARROW_UNIT = 0.05625;
export const ARROW_TAIL = -12;
export const ARROW_TIP = 4;
/** 箭身宽（模型单位）：贴图的箭身 32 × 5 像素铺在 16 个单位长上，像素取正方形 → 2.5 */
export const ARROW_WIDTH = 2.5;
/** 箭尾的十字（5 × 5 像素）在 x = −11 */
export const FIN_X = -11;
/** 环：1 是正中靶心，越大越靠外；每一环宽 1.6 个贴图像素（按切比雪夫距离，标靶的环是方的） */
export const RINGS = 5;
export const RING_WIDTH = 1.6;

/** 第 ring 环的半径范围（贴图像素，0–8，离面中心的切比雪夫距离） */
export function ringBand(ring: number): [number, number] {
  const r = Math.min(RINGS, Math.max(1, Math.round(ring)));
  return [(r - 1) * RING_WIDTH, r * RING_WIDTH - 0.15];
}

/** 命中点在面上的偏移（格，相对面中心，−0.5–0.5）：angle 是方向，u（0–1）在这一环的宽度里取半径 */
export function hitOffset(ring: number, angle: number, u: number): [number, number] {
  const [r0, r1] = ringBand(ring);
  const r = (r0 + (r1 - r0) * Math.min(1, Math.max(0, u))) / 16;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const m = Math.max(Math.abs(c), Math.abs(s), 1e-9);
  return [(c / m) * r, (s / m) * r];
}

/** 标靶被射中时的红石信号：离面中心越近越强，1–15（游戏的 getRedstoneStrength：按两个方向里离中心远的那个） */
export function signalStrength(ox: number, oy: number): number {
  const d = Math.max(Math.abs(ox), Math.abs(oy));
  const k = Math.min(1, Math.max(0, (0.5 - d) / 0.5));
  return Math.max(1, Math.ceil(15 * k));
}

/** 信号强度 → 提示音的音高（播放速率）：1 是低八度，15 是原调 */
export function signalRate(strength: number): number {
  return 2 ** ((Math.min(15, Math.max(1, strength)) - 15) / 15);
}

/**
 * 插上后的颤动（度）：游戏里命中时 shakeTime = 7（刻），每刻减 1，角度 = −sin(3s)·s，s = 7 − 已过的刻数。
 * since 是命中后过了几秒。
 */
export const SHAKE_TICKS = 7;
export function shakeAngle(since: number): number {
  if (since <= 0) return 0;
  const s = SHAKE_TICKS - since * 20;
  return s <= 0 ? 0 : -Math.sin(3 * s) * s;
}

/** 箭飞来的方向（从标靶指向射手的单位向量）和标靶转向射手的角度（弧度，绕竖轴） */
export function incoming(from: From): { dir: [number, number, number]; yaw: number } {
  const v: [number, number, number] = from === 'top' ? [0.35, 0.82, 0.45] : [from === 'left' ? -0.82 : 0.82, 0.16, 0.55];
  const n = Math.hypot(v[0], v[1], v[2]);
  return { dir: [v[0] / n, v[1] / n, v[2] / n], yaw: from === 'left' ? -0.52 : from === 'right' ? 0.52 : 0.3 };
}

/**
 * 标靶正面的中心和三个方向（单位立方体，中心在原点）：先绕 X 转 pitch、再绕 Y 转 yaw（three 的 'YXZ'）。
 * n 是朝外的法线，u 向右、v 向上（面上的切向）。
 */
export function faceFrame(yaw: number, pitch: number): { n: number[]; u: number[]; v: number[] } {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  // R = Ry · Rx 作用在 (1,0,0)、(0,1,0)、(0,0,1) 上
  const u = [cy, 0, -sy];
  const v = [sy * sp, cp, cy * sp];
  const n = [sy * cp, -sp, cy * cp];
  return { n, u, v };
}

/**
 * 飞行中的位置：s = 0 在远处，s = 1 到达命中点 hit。沿 −dir 方向的直线，加一段往上拱的弧（(1 − s)² × arc，到达时和直线相切），
 * 所以箭是斜着往下扎进去的。dist 是起点沿直线离命中点多远。
 */
export function flightPos(s: number, hit: readonly number[], dir: readonly number[], dist: number, arc: number): [number, number, number] {
  const k = 1 - Math.min(1, Math.max(0, s));
  return [(hit[0] ?? 0) + (dir[0] ?? 0) * dist * k, (hit[1] ?? 0) + (dir[1] ?? 0) * dist * k + arc * k * k, (hit[2] ?? 0) + (dir[2] ?? 0) * dist * k];
}

/** 飞行中箭头的朝向（单位向量，从箭尾指向箭头）：flightPos 对 s 的导数 */
export function flightHeading(s: number, dir: readonly number[], dist: number, arc: number): [number, number, number] {
  const k = 1 - Math.min(1, Math.max(0, s));
  const x = -(dir[0] ?? 0) * dist;
  const y = -(dir[1] ?? 0) * dist - 2 * arc * k;
  const z = -(dir[2] ?? 0) * dist;
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
}

/** 朝向 → 绕 Y 的偏航和绕 Z 的俯仰（three 的 'YZX'：先俯仰后偏航，模型的 +x 转到这个方向） */
export function headingAngles(h: readonly number[]): [number, number] {
  const x = h[0] ?? 1;
  const y = h[1] ?? 0;
  const z = h[2] ?? 0;
  return [Math.atan2(-z, x), Math.asin(Math.max(-1, Math.min(1, y)))];
}

/** 每支箭飞多久（秒）：最多 0.28 秒，射击阶段太短时按比例缩 */
export function flightTime(shots: number): number {
  return Math.min(0.28, shots * 0.6);
}

/** n 支箭的命中时刻：第一支在 start + 飞行时间，最后一支在射击阶段结束时，中间等分 */
export function hitTimes(start: number, shots: number, n: number): number[] {
  const f = flightTime(shots);
  const count = Math.max(1, Math.round(n));
  if (count === 1) return [start + f];
  const gap = (shots - f) / (count - 1);
  return Array.from({ length: count }, (_, i) => start + f + i * gap);
}

/** 每次命中时标靶闪一下（白色的不透明度）和往后一顿（格）：0.25 秒内衰减 */
export function hitPulse(t: number, hits: readonly number[]): { flash: number; knock: number } {
  let flash = 0;
  let knock = 0;
  for (const h of hits) {
    const a = t - h;
    if (a < 0 || a > 0.25) continue;
    const q = 1 - a / 0.25;
    flash = Math.max(flash, 0.55 * q * q);
    knock += 0.04 * Math.sin(Math.PI * (a / 0.25)) * q;
  }
  return { flash, knock };
}
