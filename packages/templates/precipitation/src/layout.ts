// 058 雨雪：雨、雪各自的数值，远近各层的大小和不透明度，雨的前沿和尾巴、水花的弹跳、雨声的时刻。
// 不依赖 ctx 的纯函数，验收测试直接导入。游戏里的数值凭记忆，见 docs/templates/precipitation.md 第 3 节。

export type PrecipKind = 'rain' | 'snow';
export const KINDS: readonly PrecipKind[] = ['rain', 'snow'];

export interface KindProfile {
  /** 贴图（environment/ 下的名字），64 × 256，一格宽、四格高 */
  texture: string;
  /** 每秒滚过几遍整张贴图（每列再乘 speedJitter 里的随机倍数） */
  repeatsPerSecond: number;
  /** 每列速度的随机倍数 [最小, 最大] */
  speedJitter: readonly [number, number];
  /** 列里贴图左右漂移的速度（每秒几个列宽，各列取 ±它以内的随机值）；雨不漂 */
  drift: number;
  /** 没有贴图时的颜色（贴图的平均色，对照过游戏文件） */
  fallbackColor: string;
}

/**
 * 雨：游戏里每列的 v 偏移是 ((刻数 + 列的散列) & 31 + 部分刻) / 32 × (3 + 随机)，32 刻（1.6 秒）滚过 3–4 遍贴图。
 * 雪：v 偏移是 (刻数 & 511 + 部分刻) / 512 加上一点高斯的随机，每秒只滚 0.04 遍左右，几秒的片段里几乎看不出在落，
 * 这里加快到每秒 0.16 遍；u 偏移随时间按高斯随机漂，雪花左右飘（docs/templates/precipitation.md 第 3 节）。
 */
export const PROFILES: Readonly<Record<PrecipKind, KindProfile>> = {
  rain: { texture: 'rain', repeatsPerSecond: 20 / 32, speedJitter: [3, 4], drift: 0, fallbackColor: '#4667c1' },
  snow: { texture: 'snow', repeatsPerSecond: 0.16, speedJitter: [0.7, 1.3], drift: 0.12, fallbackColor: '#ffffff' },
};

/** 远近各层：l = 0 最近。远一层列宽乘 0.55（远的看起来小、在画面里也落得慢），不透明度从 1 降到 0.4 */
export function layerProfile(l: number, layers: number): { width: number; alpha: number; depth: number } {
  const depth = layers > 1 ? l / (layers - 1) : 0;
  return { width: 0.55 ** l, alpha: 1 - 0.6 * depth, depth };
}

/** “风”（−1–1）→ 雨丝的斜率（每往下一个单位往旁边偏多少）：1 是 30° */
export function windTilt(wind: number): number {
  return Math.tan((Math.max(-1, Math.min(1, wind)) * Math.PI) / 6);
}

/** 强度（0.1–1）→ 有雨的列占多少、整体的不透明度 */
export function intensityMix(intensity: number): { density: number; alpha: number } {
  const k = Math.max(0, Math.min(1, intensity));
  return { density: 0.3 + 0.7 * k, alpha: 0.5 + 0.5 * k };
}

/**
 * 一列的前沿（进入时）或尾巴（退出时）走了多少（0–1）：每列有自己的延迟 delay（0–1），
 * 在阶段进度 p 的 [delay / 2, delay / 2 + 1/2] 里从 0 走到 1。p = 0 时都是 0，p = 1 时都是 1。
 * 着色器里是同一个式子。
 */
export function columnFront(p: number, delay: number): number {
  return Math.max(0, Math.min(1, (p - delay * 0.5) / 0.5));
}

/** 前沿（或尾巴）的高度：从画面顶边（front = 0）走到底边再往下 2 个单位（front = 1） */
export function frontY(front: number, height: number): number {
  return height / 2 - front * (height + 2);
}

/**
 * 雨滴溅起的水花（游戏里的 rain 粒子）：初速度向上 0.1–0.3 格 / 刻，重力 0.06 格 / 刻²，落回地面就消失。
 * 换成秒：向上 2–6 格 / 秒，重力 24 格 / 秒²。返回在空中的时间（秒）和最高点（格）。
 */
export const SPLASH_GRAVITY = 24;
export const SPLASH_VY: readonly [number, number] = [2, 6];
export function splashHop(vy: number, g = SPLASH_GRAVITY): { airtime: number; peak: number } {
  return { airtime: (2 * vy) / g, peak: (vy * vy) / (2 * g) };
}

/** 水花的边长（格）：游戏里 quadSize 0.1–0.2，四边形是 ±quadSize，边长 0.2–0.4 格 */
export const SPLASH_SIZE: readonly [number, number] = [0.2, 0.4];

/** 水花的总数：每秒 rate × 水花量 × 强度²，最多 cap 个 */
export const SPLASH_RATE = 120;
export const SPLASH_CAP = 3000;
export function splashCount(splashes: number, intensity: number, span: number, rate = SPLASH_RATE, cap = SPLASH_CAP): number {
  const k = Math.max(0, Math.min(1, intensity));
  return Math.max(0, Math.min(cap, Math.round(rate * Math.max(0, splashes) * k * k * Math.max(0, span))));
}

/** 雨声的时刻：从 start 起每 interval 秒一个，到 end 之前为止（再由 sampleCues 抽到最多 12 个） */
export function rainCueTimes(start: number, end: number, interval: number): number[] {
  const out: number[] = [];
  const step = Math.max(0.05, interval);
  for (let t = start; t < end; t += step) out.push(t);
  return out;
}
