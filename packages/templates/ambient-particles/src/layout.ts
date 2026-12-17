// 062 环境粒子：各种环境粒子的贴图、寿命、运动、颜色，远近层次，循环的闭式。不依赖 ctx 的纯函数，验收测试直接导入。
// 游戏里的数值凭记忆（见 docs/templates/ambient-particles.md 第 3 节）；距离、速度按画面短边归一化（游戏里是方块），
// 取的数让粒子在一段几秒的片段里看得出各自的动作。

export type AmbientKind = 'cherry' | 'ash' | 'whiteAsh' | 'crimsonSpore' | 'warpedSpore' | 'sporeBlossom' | 'firefly' | 'endRod';

export const KINDS: readonly AmbientKind[] = ['cherry', 'ash', 'whiteAsh', 'crimsonSpore', 'warpedSpore', 'sporeBlossom', 'firefly', 'endRod'];

export interface AmbientProfile {
  /** 贴图（particle/ 下的名字），按帧号排 */
  textures: readonly string[];
  /** 'random'：出生时挑一张不变（樱花）；'age'：寿命内按顺序换图（末地烛）；'single'：只有一张 */
  frames: 'random' | 'age' | 'single';
  /** 一轮的寿命（秒）[最小, 最大] */
  life: readonly [number, number];
  /** 下落速度（短边 / 秒，向下为正，负数是往上飘）[最小, 最大] */
  fall: readonly [number, number];
  /** 左右摇摆的幅度（短边）和频率（赫兹）[最小, 最大] */
  sway: number;
  swayHz: readonly [number, number];
  /** 随机游走（两个方向各叠两个正弦）的幅度（短边）和频率（赫兹） */
  jitter: number;
  jitterHz: number;
  /** 自转（弧度 / 秒）[最小, 最大]，正负随机；0 不转 */
  spin: readonly [number, number];
  /** 四边形的边长（短边）[最小, 最大]；贴图里看得见的点只占一部分（generic_0 是 8 × 8 里的一个像素） */
  size: readonly [number, number];
  /** 颜色：几种之一随机挑（sRGB 十六进制），每个粒子再乘 [shadeMin, 1] 里的随机亮度 */
  colors: readonly string[];
  shadeMin: number;
  /** 寿命开头淡入、结尾淡出各占多少 */
  fadeIn: number;
  fadeOut: number;
  /** 忽明忽暗（萤火虫）：亮度在 [1 − flicker, 1] 之间起伏 */
  flicker: number;
  /** 寿命的后半段颜色渐变到它（末地烛），null 不变 */
  fadeColor: string | null;
  /** 没有贴图时的颜色（贴图的平均色，对照过游戏文件）乘在 colors 上；形状见 index.ts */
  fallback: 'petal' | 'dot' | 'star';
  /** 预设的粒子数 */
  count: number;
}

const generic = ['generic_0'] as const;

export const PROFILES: Readonly<Record<AmbientKind, AmbientProfile>> = {
  // 樱花：12 张 3 × 3 的花瓣挑一张，转着、左右摆着慢慢飘落（FallingLeavesParticle）
  cherry: {
    textures: Array.from({ length: 12 }, (_, i) => `cherry_${i}`), frames: 'random', life: [6, 10], fall: [0.07, 0.11], sway: 0.035, swayHz: [0.25, 0.5], jitter: 0, jitterHz: 0,
    spin: [0.8, 2.2], size: [0.02, 0.03], colors: ['#ffffff'], shadeMin: 1, fadeIn: 0.08, fadeOut: 0.12, flicker: 0, fadeColor: null, fallback: 'petal', count: 120,
  },
  // 灰烬（灵魂沙峡谷）：generic_0 的一个点，深灰 0–0.5，慢慢往下飘、四处游走，寿命 1–5 秒
  ash: {
    textures: generic, frames: 'single', life: [1.5, 5], fall: [0.01, 0.03], sway: 0, swayHz: [0, 0], jitter: 0.02, jitterHz: 0.35,
    spin: [0, 0], size: [0.03, 0.045], colors: ['#808080'], shadeMin: 0.25, fadeIn: 0.15, fadeOut: 0.25, flicker: 0, fadeColor: null, fallback: 'dot', count: 250,
  },
  // 白灰（玄武岩三角洲）：颜色 (0.729, 0.694, 0.761)，重力更小，飘得更久、更多
  whiteAsh: {
    textures: generic, frames: 'single', life: [2, 5], fall: [0.005, 0.02], sway: 0, swayHz: [0, 0], jitter: 0.025, jitterHz: 0.3,
    spin: [0, 0], size: [0.03, 0.045], colors: ['#bab1c2'], shadeMin: 0.85, fadeIn: 0.15, fadeOut: 0.25, flicker: 0, fadeColor: null, fallback: 'dot', count: 500,
  },
  // 绯红孢子（绯红森林）：颜色 (0.9, 0.4, 0.5)，悬浮着几乎不动，寿命 0.8–4 秒
  crimsonSpore: {
    textures: generic, frames: 'single', life: [1, 4], fall: [0.004, 0.015], sway: 0, swayHz: [0, 0], jitter: 0.012, jitterHz: 0.4,
    spin: [0, 0], size: [0.03, 0.045], colors: ['#e66680'], shadeMin: 0.85, fadeIn: 0.2, fadeOut: 0.3, flicker: 0, fadeColor: null, fallback: 'dot', count: 300,
  },
  // 诡异孢子（诡异森林）：颜色 (0.1, 0.1, 0.3)，往下落
  warpedSpore: {
    textures: generic, frames: 'single', life: [1, 4], fall: [0.02, 0.06], sway: 0, swayHz: [0, 0], jitter: 0.01, jitterHz: 0.4,
    spin: [0, 0], size: [0.03, 0.045], colors: ['#1a1a4d'], shadeMin: 0.85, fadeIn: 0.2, fadeOut: 0.3, flicker: 0, fadeColor: null, fallback: 'dot', count: 300,
  },
  // 孢子花（繁茂洞穴）：drip_fall 的 2 × 2 点，绿色 (0.32, 0.5, 0.22)，悬浮着慢慢游走，寿命很长
  sporeBlossom: {
    textures: ['drip_fall'], frames: 'single', life: [5, 9], fall: [-0.004, 0.006], sway: 0, swayHz: [0, 0], jitter: 0.03, jitterHz: 0.15,
    spin: [0, 0], size: [0.02, 0.03], colors: ['#528038'], shadeMin: 0.9, fadeIn: 0.15, fadeOut: 0.2, flicker: 0, fadeColor: null, fallback: 'dot', count: 150,
  },
  // 萤火虫：一个亮点，四处慢慢游走，忽明忽暗
  firefly: {
    textures: ['firefly'], frames: 'single', life: [5, 9], fall: [-0.01, 0.01], sway: 0, swayHz: [0, 0], jitter: 0.06, jitterHz: 0.18,
    spin: [0, 0], size: [0.035, 0.05], colors: ['#ffffff'], shadeMin: 1, fadeIn: 0.2, fadeOut: 0.25, flicker: 0.85, fadeColor: null, fallback: 'dot', count: 40,
  },
  // 末地烛：寿命 3–3.6 秒，图从大的星芒（glitter_7）按年龄缩成一个点（glitter_0），慢慢往上飘，后半段渐变成 #F2E1C9、淡出
  endRod: {
    textures: [7, 6, 5, 4, 3, 2, 1, 0].map((i) => `glitter_${i}`), frames: 'age', life: [3, 3.6], fall: [-0.03, -0.01], sway: 0, swayHz: [0, 0], jitter: 0.015, jitterHz: 0.5,
    spin: [0, 0], size: [0.03, 0.045], colors: ['#ffffff'], shadeMin: 1, fadeIn: 0.05, fadeOut: 0.5, flicker: 0, fadeColor: '#f2e1c9', fallback: 'star', count: 60,
  },
};

/** 远近：z = 0 最近、1 最远。depth（0–1）是远近差多少：远的大小、速度乘 1 − 0.65 × depth，不透明度乘 1 − 0.55 × depth */
export function depthScale(z: number, depth: number): { scale: number; alpha: number } {
  const d = Math.max(0, Math.min(1, depth));
  const k = Math.max(0, Math.min(1, z));
  return { scale: 1 - 0.65 * d * k, alpha: 1 - 0.55 * d * k };
}

/**
 * 循环的闭式：粒子 i 的寿命 life、相位 phase（0–1），t 时刻在第几轮、这一轮的年龄（0–1）。
 * 每轮的出生点用轮号做散列重新取（着色器里同一个式子），各粒子相位错开，所以任何时刻画面里的粒子数差不多。
 */
export function cycleAt(t: number, life: number, phase: number): { cycle: number; age: number } {
  const x = t / life + phase;
  const cycle = Math.floor(x);
  return { cycle, age: x - cycle };
}

/** 寿命内的不透明度：开头淡入、结尾淡出 */
export function lifeAlpha(age: number, fadeIn: number, fadeOut: number): number {
  const a = fadeIn > 0 ? Math.min(1, age / fadeIn) : 1;
  const b = fadeOut > 0 ? Math.min(1, (1 - age) / fadeOut) : 1;
  return Math.max(0, Math.min(a, b));
}

/**
 * 整体的进入、退出：每个粒子有两个阈值 h1、h2（0–1），进入阶段的进度 pIn 过了 0.7 × h1 之后在 0.3 里淡入，
 * 退出阶段的进度 pOut 过了 0.7 × h2 之后在 0.3 里淡出。pIn = 0 或 pOut = 1 时全部看不见，粒子一个个出现、一个个消失。
 */
export function stagger(pIn: number, pOut: number, h1: number, h2: number): number {
  const a = Math.max(0, Math.min(1, (pIn - 0.7 * h1) / 0.3));
  const b = Math.max(0, Math.min(1, (1 - pOut - 0.7 * h2) / 0.3));
  return a * b;
}

/** 把位置绕回画面（四周各留 margin）：飘出一边的从对边进来，绕回发生在画面外 */
export function wrap(x: number, half: number, margin: number): number {
  const span = 2 * (half + margin);
  return ((((x + half + margin) % span) + span) % span) - half - margin;
}
