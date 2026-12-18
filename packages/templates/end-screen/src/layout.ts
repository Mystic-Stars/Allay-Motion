// 片尾画面的版式和分段时间（纯函数，T-TPL-C082 直接测）。依据见 docs/templates/end-screen.md。
// 坐标：设计单位，原点在舞台左上角、y 向下（和 _lib/gui-kit 的 unit = 1 一样）。

/** 视频位的排法 */
export type SlotLayout = 'pair' | 'stack' | 'feature';
export const SLOT_LAYOUTS: readonly SlotLayout[] = ['pair', 'stack', 'feature'];
export const toSlotLayout = (v: unknown): SlotLayout => SLOT_LAYOUTS.find((l) => l === v) ?? 'pair';

/** 版式画布：横屏、方形、竖屏各一套，按画面宽高比选，再整体缩放放进舞台 */
export type Canvas = 'landscape' | 'square' | 'portrait';
export const CANVAS_SIZE: Readonly<Record<Canvas, readonly [number, number]>> = {
  landscape: [1920, 1080],
  square: [1080, 1080],
  portrait: [1080, 1920],
};

export function chooseCanvas(aspect: number): Canvas {
  if (aspect >= 1.25) return 'landscape';
  if (aspect <= 0.8) return 'portrait';
  return 'square';
}

/** 视频位里沿宽边和高边各有几块方块（框的开口正好 16 × 9 块，即 16:9） */
export const SLOT_COLS = 16;
export const SLOT_ROWS = 9;

interface CanvasDef {
  /** 视频位开口的左上角和宽（高 = 宽 × 9 / 16） */
  slots: readonly (readonly [number, number, number])[];
  /** 头像圆心和半径 */
  avatar: readonly [number, number, number];
  /** 标题、说明的中心 x、竖直中线 y、最大宽度、字号（一个字体像素多少画布单位） */
  title: readonly [number, number, number, number];
  note: readonly [number, number, number, number];
}

// 每种排法在三种画布上的位置。数值是自己定的（见文档“依据”），保证框的外沿离画布边至少 30。
const DEFS: Readonly<Record<SlotLayout, Readonly<Record<Canvas, CanvasDef>>>> = {
  pair: {
    landscape: { slots: [[240, 290, 640], [1040, 290, 640]], avatar: [960, 850, 120], title: [960, 140, 1600, 9], note: [960, 210, 1600, 4.5] },
    square: { slots: [[57.5, 330, 440], [582.5, 330, 440]], avatar: [540, 800, 120], title: [540, 130, 1000, 8], note: [540, 195, 1000, 4] },
    portrait: { slots: [[160, 420, 760], [160, 1010, 760]], avatar: [540, 1680, 140], title: [540, 220, 1000, 9], note: [540, 300, 1000, 4.5] },
  },
  stack: {
    landscape: { slots: [[1220, 120, 560], [1220, 590, 560]], avatar: [520, 420, 150], title: [520, 680, 760, 8], note: [520, 750, 760, 4] },
    square: { slots: [[497.5, 140, 520], [497.5, 560, 520]], avatar: [232, 380, 130], title: [232, 640, 400, 5], note: [232, 700, 400, 3] },
    portrait: { slots: [[200, 860, 680], [200, 1380, 680]], avatar: [540, 400, 150], title: [540, 640, 1000, 9], note: [540, 715, 1000, 4.5] },
  },
  feature: {
    landscape: { slots: [[160, 260, 960], [1280, 260, 520]], avatar: [1540, 760, 110], title: [960, 100, 1600, 8], note: [960, 160, 1600, 4] },
    square: { slots: [[180, 200, 720], [145, 730, 400]], avatar: [790, 842, 120], title: [540, 70, 1000, 6], note: [540, 120, 1000, 3] },
    portrait: { slots: [[100, 470, 880], [132.5, 1150, 520]], avatar: [850, 1296, 150], title: [540, 260, 1000, 9], note: [540, 335, 1000, 4.5] },
  },
};

export interface SlotRect {
  /** 开口的左上角和宽高 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 一块方块的边长 */
  block: number;
}

export interface TextSpot {
  cx: number;
  y: number;
  maxW: number;
  /** 一个字体像素多少设计单位 */
  size: number;
}

export interface EndLayout {
  canvas: Canvas;
  /** 画布单位 → 设计单位 */
  scale: number;
  slots: SlotRect[];
  avatar: { cx: number; cy: number; r: number };
  title: TextSpot;
  note: TextSpot;
}

/** 选好画布、整体缩放后居中放进 stageW × stageH 的舞台 */
export function endLayout(layout: SlotLayout, stageW: number, stageH: number): EndLayout {
  const canvas = chooseCanvas(stageW / stageH);
  const [cw, ch] = CANVAS_SIZE[canvas];
  const s = Math.min(stageW / cw, stageH / ch);
  const ox = (stageW - cw * s) / 2;
  const oy = (stageH - ch * s) / 2;
  const def = DEFS[layout][canvas];
  const spot = ([cx, y, maxW, size]: readonly number[]): TextSpot => ({ cx: ox + cx! * s, y: oy + y! * s, maxW: maxW! * s, size: size! * s });
  return {
    canvas,
    scale: s,
    slots: def.slots.map(([x, y, w]) => ({ x: ox + x * s, y: oy + y * s, w: w * s, h: (w * s * SLOT_ROWS) / SLOT_COLS, block: (w * s) / SLOT_COLS })),
    avatar: { cx: ox + def.avatar[0] * s, cy: oy + def.avatar[1] * s, r: def.avatar[2] * s },
    title: spot(def.title),
    note: spot(def.note),
  };
}

/** 视频位外面一圈框的方块中心（设计单位，左上角原点）：开口 16 × 9 块，框是 18 × 11 块的最外一圈 */
export function frameCenters(slot: SlotRect, cells: readonly (readonly [number, number])[]): [number, number][] {
  return cells.map(([c, r]) => [slot.x + (c - 1 + 0.5) * slot.block, slot.y + (r - 1 + 0.5) * slot.block]);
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

/** 进入阶段里各部分的时间（占进入阶段的比例） */
export const IN = {
  background: [0, 0.25],
  title: [0.1, 0.4],
  note: [0.4, 0.7],
  /** 第 k 个视频位的框从这里开始搭 */
  frames: [
    [0.12, 0.62],
    [0.3, 0.8],
  ],
  avatar: [0.65, 0.95],
} as const;
/** 退出：字先走，框倒着拆，最后背景淡出 */
export const OUT = {
  text: [0, 0.4],
  frames: [0, 0.65],
  fill: [0, 0.45],
  avatar: [0.1, 0.5],
  background: [0.45, 1],
} as const;
/** 每块方块落位占它那一个框的搭建时间的比例 */
export const BLOCK_SHARE = 0.3;

/** 一块方块在进入阶段里的落位进度（0–1）：u 是它在框里的先后（0–1） */
export function blockIn(pin: number, u: number, range: readonly [number, number]): number {
  const [a, b] = range;
  const len = (b - a) * BLOCK_SHARE;
  const start = a + (b - a - len) * Math.min(1, Math.max(0, u));
  return sub(pin, [start, start + len]);
}

/** 落定的时刻在进入阶段里的比例（音效用） */
export function blockLanding(u: number, range: readonly [number, number]): number {
  const [a, b] = range;
  const len = (b - a) * BLOCK_SHARE;
  return a + (b - a - len) * Math.min(1, Math.max(0, u)) + len;
}

/** 退出时一块方块剩下的大小（1 → 0）：后搭的先拆 */
export function blockOut(pout: number, u: number): number {
  const [a, b] = OUT.frames;
  const len = (b - a) * 0.35;
  const start = a + (b - a - len) * (1 - Math.min(1, Math.max(0, u)));
  return 1 - cubicIn(sub(pout, [start, start + len]));
}

/** 背景压暗：dim 0–1 → 乘在贴图上的灰（#RRGGBB） */
export function dimTint(dim: number): string {
  const v = Math.round(255 * (1 - Math.min(1, Math.max(0, dim))));
  const h = v.toString(16).padStart(2, '0').toUpperCase();
  return `#${h}${h}${h}`;
}
