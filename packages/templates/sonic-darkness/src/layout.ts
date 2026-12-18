// 067 音波与黑暗：心跳一下黑暗合拢一截的阶梯、黑暗边缘的半径、音波环的出生时刻。不依赖 ctx 的纯函数，验收测试直接导入；
// 着色器里用的是 update(t) 算好的半径（uniform）。

/** 每次心跳里黑暗合拢用掉这一拍的前多少（之后停住，直到下一拍） */
export const BEAT_ATTACK = 0.35;

/**
 * 心跳的阶梯：p（0–1）分成 n 拍，每拍开头快速合拢一截（smoothstep），然后停住。p = 0 时 0、p = 1 时正好 1。
 */
export function beatSteps(p: number, n: number): number {
  const k = Math.max(1, Math.floor(n));
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const x = p * k;
  const i = Math.floor(x);
  const f = Math.min(1, (x - i) / BEAT_ATTACK);
  return (i + f * f * (3 - 2 * f)) / k;
}

/** 一拍里的“跳”：拍子开头最强、很快落下（0–1）；黑暗在这一下略微透亮（心跳时视野一亮一暗） */
export function beatThrob(p: number, n: number): number {
  const k = Math.max(1, Math.floor(n));
  if (p <= 0 || p >= 1) return 0;
  const f = (p * k) % 1;
  return Math.exp(-f * 9);
}

/**
 * 黑暗的半径：s = 0 时 r0（画面外，全空），s = 1 时 −soft（整个画面都在边缘以外，全黑）。
 * 着色器里黑暗的不透明度是 smoothstep(r − soft, r, 到中心的距离)。
 */
export function darknessRadius(s: number, r0: number, soft: number): number {
  return (r0 + soft) * (1 - s) - soft;
}

/** 黑暗在距离 d 处的不透明度（同着色器，不含边缘的噪声起伏） */
export function darknessAlpha(d: number, r: number, soft: number): number {
  const x = Math.min(1, Math.max(0, (d - (r - soft)) / Math.max(1e-6, soft)));
  return x * x * (3 - 2 * x);
}

/** 几拍：时长 × 每秒几拍，取整，至少 1 拍 */
export function beatCount(seconds: number, perSecond: number): number {
  return Math.max(1, Math.round(seconds * perSecond));
}

/** 音波环的出生时刻：跟着进入阶段的前几拍（一拍一个）；拍子比环少时均匀排在进入阶段的前 70% */
export function ringTimes(start: number, len: number, beats: number, rings: number): number[] {
  const n = Math.max(0, Math.floor(rings));
  if (n === 0) return [];
  if (n <= beats) return Array.from({ length: n }, (_, k) => start + (k * len) / beats);
  return Array.from({ length: n }, (_, k) => start + (n === 1 ? 0 : (k * len * 0.7) / (n - 1)));
}
