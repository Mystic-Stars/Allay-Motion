// 片头标志的形状、版式和分段时间（纯函数，T-TPL-C083 直接测）。依据见 docs/templates/intro-logo.md。
// 坐标：设计单位，原点在舞台中心、+y 向上（同 ctx.stage）。

export type RevealShape = 'circle' | 'square' | 'logoBox';
export const REVEAL_SHAPES: readonly RevealShape[] = ['circle', 'square', 'logoBox'];
export const toRevealShape = (v: unknown): RevealShape => REVEAL_SHAPES.find((s) => s === v) ?? 'circle';

/** 破坏裂纹的阶段数（block/destroy_stage_0–9） */
export const CRACK_STAGES = 10;
/** 方块种类最多几种（每种一次绘制） */
export const MAX_KINDS = 8;

/**
 * 格子中心 (x, y) 在洞里有多深：≤ 1 在洞里。circle、square 的半径是 r；logoBox 是半宽 hx、半高 hy 的框。
 * 按格子边长 cell 放宽半格，挨着洞边的格子只要压到洞就算在里面。
 */
export function holeDepth(shape: RevealShape, x: number, y: number, r: number, hx: number, hy: number, cell: number): number {
  const pad = cell / 2;
  if (shape === 'circle') return Math.hypot(x, y) / Math.max(1e-6, r + pad);
  if (shape === 'square') return Math.max(Math.abs(x), Math.abs(y)) / Math.max(1e-6, r + pad);
  return Math.max(Math.abs(x) / Math.max(1e-6, hx + pad), Math.abs(y) / Math.max(1e-6, hy + pad));
}

/** 洞里的格子挖开的先后（0–1）：按深度排，最浅（中心）的是 0。jitter 是每格 [0, 1) 的随机数，打乱同一圈的先后 */
export function revealOrder(depth: readonly number[], jitter: readonly number[]): number[] {
  if (depth.length <= 1) return depth.map(() => 0);
  const key = depth.map((d, i) => d + 0.08 * (jitter[i] ?? 0));
  const lo = Math.min(...key);
  const hi = Math.max(...key);
  return key.map((k) => (hi > lo ? (k - lo) / (hi - lo) : 0));
}

export interface ContentLayout {
  /** 标志图片的中心和大小（没有标志时宽高为 0） */
  logo: { y: number; w: number; h: number };
  nameY: number;
  taglineY: number;
  /** 整块内容（标志、名字、标语）的半宽、半高，logoBox 的洞按它挖 */
  hx: number;
  hy: number;
}

/**
 * 标志在上、名字和标语在下，整块在画面中心竖直居中。short 是画面短边；logoAspect 为 null 时没有标志；
 * nameW/H、tagW/H 是文字的宽高（设计单位，没有那段文字时为 0）。
 */
export function contentLayout(short: number, logoAspect: number | null, logoSize: number, nameW: number, nameH: number, tagW: number, tagH: number): ContentLayout {
  const box = short * logoSize;
  let lw = 0;
  let lh = 0;
  if (logoAspect !== null) {
    const a = logoAspect > 0 && Number.isFinite(logoAspect) ? logoAspect : 1;
    if (a >= 1) {
      lw = box;
      lh = box / a;
    } else {
      lh = box;
      lw = box * a;
    }
  }
  const gap = short * 0.03;
  const parts = [lh, nameH, tagH].filter((h) => h > 0);
  const total = parts.reduce((s, h) => s + h, 0) + gap * Math.max(0, parts.length - 1);
  let top = total / 2;
  const take = (h: number) => {
    if (h <= 0) return top;
    const c = top - h / 2;
    top -= h + gap;
    return c;
  };
  const logoY = take(lh);
  const nameY = take(nameH);
  const taglineY = take(tagH);
  const margin = short * 0.05;
  return { logo: { y: logoY, w: lw, h: lh }, nameY, taglineY, hx: Math.max(lw, nameW, tagW) / 2 + margin, hy: total / 2 + margin };
}

/** p 在 [a, b] 里的进度，两端精确 */
export function sub(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p <= a) return 0;
  if (p >= b) return 1;
  return (p - a) / (b - a);
}
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);

/** 进入阶段：墙一块块冒出来，然后从中间挖开，标志和文字跟着出来 */
export const IN = { wall: [0, 0.28], reveal: [0.3, 1], logo: [0.45, 0.85], tagline: [0.7, 1] } as const;
/** 退出阶段：方块填回去（外圈先），内容在填满时藏掉，然后整面墙往下掉 */
export const OUT = { refill: [0, 0.42], vanish: [0.48, 1] } as const;

/** 一格在 [a, b] 里错开的窗口：share 是每格占的比例，u（0–1）越大越晚 */
export function cellWindow(range: readonly [number, number], u: number, share: number): [number, number] {
  const [a, b] = range;
  const len = (b - a) * share;
  const start = a + (b - a - len) * Math.min(1, Math.max(0, u));
  return [start, start + len];
}

/** 墙冒出来：u 是随机先后，返回大小（0 → 1，带回弹） */
export function wallIn(pin: number, u: number): number {
  return sub(pin, cellWindow(IN.wall, u, 0.35));
}

export interface BreakState {
  /** 方块剩下的大小（1 → 0） */
  scale: number;
  /** 显示第几阶段的裂纹（-1 不显示） */
  crack: number;
}

/** 挖开：先在 70% 的时间里出裂纹 0–9，再在剩下的 30% 里缩没 */
export function breakState(pin: number, u: number): BreakState {
  const p = sub(pin, cellWindow(IN.reveal, u, 0.3));
  if (p <= 0) return { scale: 1, crack: -1 };
  if (p < 0.7) return { scale: 1, crack: Math.min(CRACK_STAGES - 1, Math.floor((p / 0.7) * CRACK_STAGES)) };
  return { scale: 1 - cubicIn((p - 0.7) / 0.3), crack: p >= 1 ? -1 : CRACK_STAGES - 1 };
}

/** 挖掉的时刻在进入阶段里的比例（音效用） */
export function breakAt(u: number): number {
  return cellWindow(IN.reveal, u, 0.3)[1];
}

/** 填回去：外圈（u 大的）先填；返回落位进度 0 → 1 */
export function refillIn(pout: number, u: number): number {
  return sub(pout, cellWindow(OUT.refill, 1 - u, 0.3));
}
export function refillAt(u: number): number {
  return cellWindow(OUT.refill, 1 - u, 0.3)[1];
}

/** 整面墙往下掉：r 是每格 [0, 1) 的随机先后；返回往下掉了几个格子边长、剩下的大小 */
export function vanish(pout: number, r: number): { drop: number; scale: number } {
  const p = sub(pout, cellWindow(OUT.vanish, r, 0.45));
  return { drop: 3 * p * p, scale: 1 - cubicIn(p) };
}
