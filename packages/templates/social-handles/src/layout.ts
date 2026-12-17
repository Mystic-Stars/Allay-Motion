// 账号条的版式和分段时间（纯函数，T-TPL-C084 直接测）。单位是界面像素，y 向下。依据见 docs/templates/social-handles.md。

/** 物品栏格子 18 × 18，物品（图标）16 × 16 在格子里 (1, 1) */
export const SLOT = 18;
export const ICON = 16;
/** 行距 20（格子之间空 2），文字在格子右边空 4、竖直居中（一行字高 8） */
export const ROW_PITCH = 20;
export const TEXT_GAP = 4;
export const TEXT_H = 8;
export const MAX_ROWS = 4;
/** panel 样式：整块容器面板四周空 7（容器界面的边距），面板有 3 像素的立体边 */
export const PANEL_PAD = 7;

/** 没有格子贴图时照游戏的格子画：左上两条边深、右下两条边浅、中间灰（容器贴图里的颜色） */
export const SLOT_DARK = '#373737';
export const SLOT_LIGHT = '#FFFFFF';
export const SLOT_FILL = '#8B8B8B';
export const PANEL_FILL = '#C6C6C6';

export const SLOT_STYLES = ['slot', 'panel', 'tag'] as const;
export type SlotStyle = (typeof SLOT_STYLES)[number];

export interface RowsLayout {
  width: number;
  height: number;
  /** 第 i 行格子的左上角 */
  slots: [number, number][];
  textX: number;
  /** 第 i 行文字的上边 */
  textTops: number[];
}

/** n 行，文字最宽 textW。panel 样式外面多一圈面板的边距 */
export function rowsLayout(n: number, textW: number, style: SlotStyle): RowsLayout {
  const rows = Math.max(1, Math.min(MAX_ROWS, Math.round(n)));
  const pad = style === 'panel' ? PANEL_PAD : 0;
  const slots: [number, number][] = Array.from({ length: rows }, (_, i) => [pad, pad + i * ROW_PITCH]);
  const textX = pad + SLOT + TEXT_GAP;
  return {
    width: textX + Math.max(16, Math.ceil(textW)) + (style === 'panel' ? PANEL_PAD : 2),
    height: 2 * pad + (rows - 1) * ROW_PITCH + SLOT,
    slots,
    textX,
    textTops: slots.map(([, y]) => y + (SLOT - TEXT_H) / 2),
  };
}

/** 没有贴图时一个格子的三块（相对格子左上角）：先铺浅色、再盖深色、最后中间的灰，留下左上两条深边、右下两条浅边。打包后的 JS 推不出元组，所以写成对象 */
export function plainSlot(): { x: number; y: number; w: number; h: number; color: string }[] {
  return [
    { x: 0, y: 0, w: SLOT, h: SLOT, color: SLOT_LIGHT },
    { x: 0, y: 0, w: SLOT - 1, h: SLOT - 1, color: SLOT_DARK },
    { x: 1, y: 1, w: SLOT - 2, h: SLOT - 2, color: SLOT_FILL },
  ];
}

/**
 * 各行进入的时间窗：第 i 行晚 stagger × i 秒开始，每行用的时间相同，最后一行恰好在进入阶段结束时到位。
 * stagger 太大放不下时按比例压缩。返回每行的 [开始, 结束]
 */
export function rowWindows(start: number, end: number, rows: number, stagger: number): [number, number][] {
  const n = Math.max(1, rows);
  const span = Math.max(1e-4, end - start);
  const s = Math.min(Math.max(0, stagger), (span * 0.7) / Math.max(1, n - 1));
  const each = span - s * (n - 1);
  return Array.from({ length: n }, (_, i) => [start + s * i, start + s * i + each]);
}

/** p 在 [a, b] 里的进度，两端精确 */
export function within(t: number, w: readonly [number, number]): number {
  if (t <= w[0]) return 0;
  if (t >= w[1]) return 1;
  return (t - w[0]) / (w[1] - w[0]);
}

export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

/**
 * 一行的样子：pin、pout 是这一行自己的进入、退出进度。
 * 进入：整行从左边 24 像素外滑进来，格子回弹放大，图标稍晚弹进格子，文字跟着淡入；退出：往左滑走、淡出。
 */
export function rowState(pin: number, pout: number): { shift: number; slot: number; icon: number; text: number } {
  const icon = backOut(Math.min(1, Math.max(0, (pin - 0.3) / 0.7)));
  return {
    shift: -24 * (1 - cubicOut(pin)) - 24 * cubicIn(pout) + 0,
    slot: backOut(Math.min(1, pin / 0.6)) * (1 - cubicIn(pout)),
    icon: icon * (1 - cubicIn(pout)),
    text: Math.min(1, Math.max(0, (pin - 0.4) / 0.6)) * (1 - pout),
  };
}
