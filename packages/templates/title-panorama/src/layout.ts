// 036 主菜单的版式、标语的缩放和进入的节奏（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/title-panorama.md。

/** 标题区（游戏里是标志）：256 × 44，水平居中，上边 y = 30 */
export const LOGO_W = 256;
export const LOGO_H = 44;
export const LOGO_Y = 30;
/** 游戏标志贴图里标志那一块：256 × 64 的图上取左上 256 × 44；“Java 版”字样在 128 × 16 的图上取 98 × 14，画在标志左边 + 88、上边 + 37 */
export const LOGO_UV_H = 44 / 64;
export const EDITION_W = 98;
export const EDITION_H = 14;
export const EDITION_UV = [98 / 128, 14 / 16] as const;
export const EDITION_DX = 88;
export const EDITION_DY = 37;

/** 标语：中心在 (w/2 + 90, 70)，转 −20°，黄色 0xFFFF00 */
export const SPLASH_DX = 90;
export const SPLASH_Y = 70;
export const SPLASH_ANGLE = -20;
export const SPLASH_COLOR = '#FFFF00';

/**
 * 标语的缩放：1.8 − |sin(2π × 秒的小数部分)| × 0.1，再乘 100 / (文字宽 + 32)（文字越长越小）。
 * 一秒里胀缩两次；textWidth 是界面像素
 */
export function splashScale(t: number, textWidth: number): number {
  const frac = t - Math.floor(t);
  return (1.8 - Math.abs(Math.sin(frac * Math.PI * 2)) * 0.1) * (100 / (Math.max(0, textWidth) + 32));
}

/** 按钮：整行 200 宽、半行两个各 98 宽（中间空 4），行距 24；第一行在 h/4 + 48；空行多空 12 */
export const FULL_W = 200;
export const HALF_W = 98;
export const ROW_STEP = 24;
export const ROW_H = 20;
export const FIRST_ROW = 48;
export const GAP = 12;
export const MAX_ROWS = 8;

export interface MenuRow {
  labels: string[];
  /** 这一行前面多空的界面像素（前面有几个空行就是几个 12） */
  gapBefore: number;
}

/** 多行文字 → 按钮行：“ | ”隔开两个半宽按钮；空行在下一行前面多空 12；最多 8 行 */
export function parseMenu(text: string): MenuRow[] {
  const rows: MenuRow[] = [];
  let gap = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      if (rows.length > 0) gap += GAP;
      continue;
    }
    const labels = line
      .split('|')
      .map((s) => s.trim())
      .slice(0, 2);
    rows.push({ labels: labels.length === 2 && labels[1] === '' ? [labels[0]!] : labels, gapBefore: gap });
    gap = 0;
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}

export interface ButtonBox {
  x: number;
  y: number;
  w: number;
  label: string;
  /** 从 1 起，从左到右、从上到下 */
  index: number;
}

export function buttonBoxes(rows: readonly MenuRow[], guiW: number, guiH: number): ButtonBox[] {
  const cx = Math.floor(guiW / 2);
  let y = Math.floor(guiH / 4) + FIRST_ROW;
  const out: ButtonBox[] = [];
  rows.forEach((row, i) => {
    if (i > 0) y += ROW_STEP;
    y += row.gapBefore;
    if (row.labels.length === 1) out.push({ x: cx - FULL_W / 2, y, w: FULL_W, label: row.labels[0]!, index: out.length + 1 });
    else row.labels.forEach((label, c) => out.push({ x: c === 0 ? cx - FULL_W / 2 : cx + 2, y, w: HALF_W, label, index: out.length + 1 }));
  });
  return out;
}

/** 按钮区从 h/4 + 48 起的总高（界面像素） */
export function menuHeight(rows: readonly MenuRow[]): number {
  if (rows.length === 0) return 0;
  return rows.reduce((h, r, i) => h + r.gapBefore + (i > 0 ? ROW_STEP : 0), 0) + ROW_H;
}

/** 左下角的版本号：(2, h − 10)；右下角的版权行：右边在 w − 2，同一高度 */
export const CORNER_Y_FROM_BOTTOM = 10;

/** 放得下这个界面要的大小（界面像素）：宽要容下标题区和标语；高要让按钮区的底在左下角那行字上面 */
export function neededSize(rows: readonly MenuRow[]): { width: number; height: number } {
  const bottom = FIRST_ROW + menuHeight(rows) + CORNER_Y_FROM_BOTTOM + 2;
  // floor(h/4) + bottom ≤ h  →  h ≥ bottom × 4/3（再取整、留一点）
  return { width: LOGO_W + 8, height: Math.max(LOGO_Y + LOGO_H + 40, Math.ceil((bottom * 4) / 3) + 2) };
}

/**
 * 进入：游戏第一次打开主菜单时，全景图先在前一半时间里淡入，按钮、标题、标语再在后一半淡入
 * （游戏里各 1 秒）。p 是进入阶段的进度 0–1，返回两层的不透明度
 */
export function introAlpha(p: number): { panorama: number; widgets: number } {
  const q = Math.min(1, Math.max(0, p));
  return { panorama: Math.min(1, q * 2), widgets: Math.max(0, q * 2 - 1) };
}
