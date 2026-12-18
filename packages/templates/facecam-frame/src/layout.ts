// 摄像头边框的版式和分段时间（纯函数，T-TPL-C090 直接测）。依据见 docs/templates/facecam-frame.md。
// 坐标：设计单位，原点在舞台中心、+y 向上（同 ctx.stage）。

export type Anchor = 'topLeft' | 'top' | 'topRight' | 'left' | 'center' | 'right' | 'bottomLeft' | 'bottom' | 'bottomRight';
export const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
export const toAnchor = (v: unknown): Anchor => ANCHORS.find((a) => a === v) ?? 'bottomRight';

/** 名称标签的底色：25% 不透明的黑（0x40000000） */
export const PLATE_ALPHA = 0x40 / 255;

export interface FrameLayout {
  /** 一块方块的边长（放不下时缩小了的） */
  block: number;
  /** 框外沿的左上角（舞台坐标，y 向上，所以是左边和上边）、宽高 */
  left: number;
  top: number;
  width: number;
  height: number;
  /** 名牌挂点（框下沿的中点） */
  plateX: number;
  plateY: number;
}

/**
 * cols × rows 块的开口，外面一圈框，下面挂 plateH 高的名牌；按 anchor 停靠，离画面边 margin。
 * 放不下时把方块缩小到放得下为止。
 */
export function frameLayout(stageW: number, stageH: number, cols: number, rows: number, blockSize: number, plateH: number, anchor: Anchor, margin: number): FrameLayout {
  const c = Math.max(1, Math.round(cols)) + 2;
  const r = Math.max(1, Math.round(rows)) + 2;
  const m = Math.max(0, Math.min(margin, stageW / 4, stageH / 4));
  const b = Math.max(1, Math.min(blockSize, (stageW - 2 * m) / c, (stageH - 2 * m - plateH) / r));
  const width = c * b;
  const height = r * b;
  const boxH = height + plateH;
  const isLeft = anchor === 'topLeft' || anchor === 'left' || anchor === 'bottomLeft';
  const isRight = anchor === 'topRight' || anchor === 'right' || anchor === 'bottomRight';
  const isTop = anchor === 'topLeft' || anchor === 'top' || anchor === 'topRight';
  const isBottom = anchor === 'bottomLeft' || anchor === 'bottom' || anchor === 'bottomRight';
  const left = isLeft ? -stageW / 2 + m : isRight ? stageW / 2 - m - width : -width / 2;
  const top = isTop ? stageH / 2 - m : isBottom ? -stageH / 2 + m + boxH : boxH / 2;
  return { block: b, left, top, width, height, plateX: left + width / 2, plateY: top - height };
}

/** 框上第 (c, r) 格（ringCells 的格子，行从上往下）的中心 */
export function cellCenter(f: FrameLayout, c: number, r: number): [number, number] {
  return [f.left + (c + 0.5) * f.block, f.top - (r + 0.5) * f.block];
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

/** 进入：框一块块搭（0–75%），名牌从下沿垂下来（70%–100%）；退出：名牌收上去（0–35%），框倒着拆（25%–100%） */
export const IN = { frame: [0, 0.75], plate: [0.7, 1] } as const;
export const OUT = { plate: [0, 0.35], frame: [0.25, 1] } as const;
/** 每块落位占搭框时间的比例 */
export const BLOCK_SHARE = 0.3;

function window(range: readonly [number, number], u: number, share: number): [number, number] {
  const [a, b] = range;
  const len = (b - a) * share;
  const start = a + (b - a - len) * Math.min(1, Math.max(0, u));
  return [start, start + len];
}

/** 一块方块的落位进度（0–1）；u 是它的先后 */
export const blockIn = (pin: number, u: number): number => sub(pin, window(IN.frame, u, BLOCK_SHARE));
/** 落定的时刻在进入阶段里的比例 */
export const blockLanding = (u: number): number => window(IN.frame, u, BLOCK_SHARE)[1];
/** 退出时剩下的大小（1 → 0）：后搭的先拆 */
export const blockOut = (pout: number, u: number): number => 1 - cubicIn(sub(pout, window(OUT.frame, 1 - u, 0.35)));

/**
 * 名牌挂上以后的摆动（弧度）：since 是垂下来以后过了几秒。衰减的正弦，摆幅 amp，约 0.8 秒一个来回，约 2 秒后几乎停住
 */
export function swing(since: number, amp: number): number {
  if (since <= 0) return 0;
  return amp * Math.exp(-since * 2.2) * Math.sin(since * 2 * Math.PI * 1.25);
}
