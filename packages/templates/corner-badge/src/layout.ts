// 角标的版式、掉落物的转动和浮动、分段时间（纯函数，T-TPL-C087 直接测）。依据见 docs/templates/corner-badge.md。
// 舞台坐标：设计单位，原点在中心、+y 向上。S 是物品的边长（设计单位）。

export type Corner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
export const CORNERS: readonly Corner[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
export const toCorner = (v: unknown): Corner => CORNERS.find((c) => c === v) ?? 'topRight';

/**
 * 掉落物：游戏里每刻转 1/20 弧度（20 刻一秒，所以是每秒 1 弧度，约 6.3 秒一圈），
 * 上下浮动 sin(刻 / 10 + 偏移) × 0.1 + 0.1 格（约 3.1 秒一个来回）。地上的平面物品画成 0.5 格大，
 * 所以浮动的幅度是物品边长的 0.2，整体抬高 0.2。
 */
export const SPIN_RATE = 1;
export const BOB_RATE = 2;
export const BOB = 0.2;

/** t 秒时的转角（弧度）和抬高（物品边长的倍数）；offset 是游戏里每个掉落物随机的相位 */
export function spinAngle(t: number, spin: number, offset: number): number {
  return (t * SPIN_RATE + offset) * spin;
}
export function bobLift(t: number, bob: number, offset: number): number {
  return (Math.sin(t * BOB_RATE + offset) * BOB + BOB) * bob;
}

/** 文字的字号（一个字体像素的设计单位）= 物品边长 × TEXT_SCALE；离物品 GAP × S */
export const TEXT_SCALE = 0.06;
export const GAP = 0.12;

export interface BadgeLayout {
  /** 物品静止时（不浮动）的中心 */
  x: number;
  y: number;
  /** 文字的锚点（align 那一边）和对齐方向 */
  labelX: number;
  labelY: number;
  align: 'left' | 'right';
  /** 文字放得下的最大宽度 */
  labelMax: number;
}

/**
 * 物品贴在角落，四周空 margin（设计单位）。浮动最多往上抬 2 × BOB × bob 个边长：贴在上面的角时往下让出这一段，不出画。
 * 文字在物品朝画面中间那一边，竖直对着浮动的中间。
 */
export function badgeLayout(stageW: number, stageH: number, corner: Corner, S: number, margin: number, bob: number): BadgeLayout {
  const left = corner === 'topLeft' || corner === 'bottomLeft';
  const top = corner === 'topLeft' || corner === 'topRight';
  const lift = 2 * BOB * Math.max(0, bob) * S;
  const x = left ? -stageW / 2 + margin + S / 2 : stageW / 2 - margin - S / 2;
  const y = top ? stageH / 2 - margin - S / 2 - lift : -stageH / 2 + margin + S / 2;
  const gap = GAP * S;
  return {
    x,
    y,
    labelX: left ? x + S / 2 + gap : x - S / 2 - gap,
    labelY: y + lift / 2,
    align: left ? 'left' : 'right',
    labelMax: Math.max(0, stageW - 2 * margin - S - gap),
  };
}

/** p 在 [a, b] 里的进度，两端精确 */
export function sub(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p <= a) return 0;
  if (p >= b) return 1;
  return (p - a) / (b - a);
}
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
/** 回弹（过冲约 10%） */
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

export interface BadgeState {
  /** 物品的缩放（0–约 1.1） */
  scale: number;
  /** 文字的不透明度和朝物品方向的偏移（物品边长的倍数，0 时到位） */
  text: number;
  textShift: number;
}

/** 平滑的 0 → 1（三次 Hermite），两端精确 */
export const smooth = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p));

/** 进入：物品弹出来（0–0.7），文字从物品后面滑出（0.35–1）；退出：文字先收（0–0.5），物品平滑地缩没（0.2–1；评审截图里 cubicIn 收得太晚，像最后一帧突然消失） */
export function badgeState(pin: number, pout: number): BadgeState {
  const tin = sub(pin, [0.35, 1]);
  const tout = sub(pout, [0, 0.5]);
  return {
    scale: backOut(sub(pin, [0, 0.7])) * (1 - smooth(sub(pout, [0.2, 1]))),
    text: tin * (1 - tout),
    // + 0：把 −0 变成 0
    textShift: 0.3 * (1 - cubicOut(tin)) + 0.3 * cubicIn(tout) + 0,
  };
}
