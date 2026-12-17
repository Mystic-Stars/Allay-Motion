// 063 粒子迸发：各种粒子的运动参数、每次迸发的时刻、闭式的位移、音符的颜色。不依赖 ctx 的纯函数，验收测试直接导入。
// 运动参数是把游戏里每刻的“速度乘 friction、y 速度减 gravity”换成连续时间的阻力和重力（_lib/particles.ts 的做法），
// 距离按“散开的范围”R 归一化（游戏里是方块）。具体的数值凭记忆，见 docs/templates/particle-burst.md 第 3 节。

export type BurstKind = 'crit' | 'magicCrit' | 'heart' | 'angry' | 'happy' | 'note' | 'damage' | 'gust';

export const KINDS: readonly BurstKind[] = ['crit', 'magicCrit', 'heart', 'angry', 'happy', 'note', 'damage', 'gust'];

export interface KindProfile {
  /** 贴图（particle/ 下的名字），按帧号排 */
  textures: readonly string[];
  /** 'age'：寿命内按顺序换图（旋风）；'fixed'：只有一张 */
  frames: 'age' | 'fixed';
  /** 寿命（秒） */
  life: readonly [number, number];
  /** 初速度的大小（R / 秒） */
  speed: readonly [number, number];
  /** 额外向上的初速度（R / 秒） */
  rise: number;
  /** 阻力（每秒），由每刻的 friction 换算：−20 ln(friction) */
  drag: number;
  /** 重力（R / 秒²，向下为正），乘上“重力”参数 */
  gravity: number;
  /** 出生点在原点周围多大的范围里（R） */
  jitter: number;
  /** 大小的倍数（相对“大小”参数） */
  size: number;
  /** 寿命内缩小多少（0 不缩） */
  shrink: number;
  /** 颜色：'none' 贴图原色；'gray' 0.6–0.9 的灰；'magic' 灰再乘 (0.3, 0.8, 1)；'note' 按音高 */
  tint: 'none' | 'gray' | 'magic' | 'note';
  /** 游戏里是加法混合的（旋风）：亮度当覆盖率 */
  additive: boolean;
  /** 没有贴图时的颜色（贴图的平均色，对照过游戏文件）和形状 */
  fallbackColor: string;
  fallback: 'diamond' | 'disc' | 'ring';
}

const drag = (friction: number) => -20 * Math.log(friction);

export const PROFILES: Readonly<Record<BurstKind, KindProfile>> = {
  // 暴击：寿命 6 / (随机 × 0.8 + 0.6) 刻，friction 0.7，向外飞出去很快停下
  crit: { textures: ['critical_hit'], frames: 'fixed', life: [0.21, 0.5], speed: [3.5, 7], rise: 0.6, drag: drag(0.7), gravity: 1.2, jitter: 0.15, size: 1, shrink: 0, tint: 'gray', additive: false, fallbackColor: '#e7e7e7', fallback: 'diamond' },
  magicCrit: { textures: ['enchanted_hit'], frames: 'fixed', life: [0.21, 0.5], speed: [3.5, 7], rise: 0.6, drag: drag(0.7), gravity: 1.2, jitter: 0.15, size: 1, shrink: 0, tint: 'magic', additive: false, fallbackColor: '#bcbcbc', fallback: 'diamond' },
  // 爱心、村民生气：寿命 16 刻，friction 0.86，慢慢往上飘
  heart: { textures: ['heart'], frames: 'fixed', life: [0.8, 0.8], speed: [0.1, 0.35], rise: 1.6, drag: drag(0.86), gravity: 0, jitter: 0.45, size: 1.5, shrink: 0, tint: 'none', additive: false, fallbackColor: '#ae2424', fallback: 'disc' },
  angry: { textures: ['angry'], frames: 'fixed', life: [0.8, 0.8], speed: [0.1, 0.35], rise: 1.6, drag: drag(0.86), gravity: 0, jitter: 0.45, size: 1.5, shrink: 0, tint: 'none', additive: false, fallbackColor: '#9a8763', fallback: 'disc' },
  // 村民高兴：一团绿色的星点浮着，几乎不动
  happy: { textures: ['glint'], frames: 'fixed', life: [0.6, 1.0], speed: [0.05, 0.3], rise: 0.25, drag: drag(0.96), gravity: 0, jitter: 0.7, size: 1, shrink: 0, tint: 'none', additive: false, fallbackColor: '#00ae2d', fallback: 'diamond' },
  // 音符：往上一窜就停，寿命 6 刻；颜色按音高
  note: { textures: ['note'], frames: 'fixed', life: [0.3, 0.3], speed: [0, 0.2], rise: 3.6, drag: drag(0.66), gravity: 0, jitter: 0.5, size: 1.5, shrink: 0, tint: 'note', additive: false, fallbackColor: '#ffffff', fallback: 'disc' },
  // 伤害爱心：往上、往外蹦出来再落下，寿命 20 刻
  damage: { textures: ['damage'], frames: 'fixed', life: [0.8, 1.0], speed: [1, 2.5], rise: 2.2, drag: drag(0.7), gravity: 6, jitter: 0.2, size: 1, shrink: 0, tint: 'none', additive: false, fallbackColor: '#7a2a2a', fallback: 'disc' },
  // 旋风（风弹爆开）：12 帧，寿命 12 刻，原地不动，贴图是加法混合的
  gust: { textures: Array.from({ length: 12 }, (_, i) => `gust_${i}`), frames: 'age', life: [0.6, 0.6], speed: [0, 0.05], rise: 0, drag: 0, gravity: 0, jitter: 0.6, size: 3, shrink: 0, tint: 'none', additive: true, fallbackColor: '#f0f0f0', fallback: 'ring' },
};

/** 第 k 次迸发的时刻：从 first 起，hold 里均匀排 repeat 次（最后一次在 first + hold × (repeat − 1) / repeat） */
export function burstTimes(first: number, hold: number, repeat: number): number[] {
  const n = Math.max(1, Math.floor(repeat));
  return Array.from({ length: n }, (_, k) => first + (hold * k) / n);
}

/**
 * 带阻力和重力的闭式位移（舞台坐标，+y 向上）：dv/dt = −k·v − g·ŷ。
 * x = vx·E，y = vy·E − g·(s − E)/k，E = (1 − e^(−k·s)) / k；k → 0 时退化成匀加速。
 * 着色器里是同一个式子（index.ts 的 MOTION）。
 */
export function burstOffset(s: number, vx: number, vy: number, k: number, g: number): [number, number] {
  if (k < 1e-4) return [vx * s, vy * s - 0.5 * g * s * s];
  const e = (1 - Math.exp(-k * s)) / k;
  return [vx * e, vy * e - (g * (s - e)) / k];
}

/** 音符的颜色（游戏里音符粒子按音高 0–24 染色，sRGB 的 0–1）：三个相位差 1/3 的正弦 */
export function noteColor(pitch: number): [number, number, number] {
  const p = pitch / 24;
  const c = (phase: number) => Math.max(0, Math.sin((p + phase) * Math.PI * 2) * 0.65 + 0.35);
  return [c(0), c(1 / 3), c(2 / 3)];
}

/** 音符盒的音高 n（0–24）对应的播放速率：2^((n − 12) / 12) */
export function noteRate(pitch: number): number {
  return 2 ** ((pitch - 12) / 12);
}
