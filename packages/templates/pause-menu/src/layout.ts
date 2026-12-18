// 037 游戏菜单的版式（界面像素）。纯函数，验收测试直接导入。依据见 docs/templates/pause-menu.md。

/** 按钮：整行 204 宽，半行两个各 98 宽；格子四周留 4（顶上一行留 50），所以一行占 24、整格宽 212 */
export const FULL_W = 204;
export const HALF_W = 98;
export const CELL_PAD = 4;
export const FIRST_PAD = 50;
export const ROW_H = 20;
export const GRID_W = FULL_W + 2 * CELL_PAD;
/** 标题“游戏菜单”的上边 */
export const TITLE_Y = 40;
/** 格子整体竖直方向停在剩余空间的 1/4 处 */
export const GRID_ALIGN_Y = 0.25;
/** 最多几行按钮 */
export const MAX_ROWS = 8;

/** 1.20.4 及更早：整屏竖直渐变的蒙层（ARGB） */
export const DIM_TOP = 0xc0101010;
export const DIM_BOTTOM = 0xd0101010;
/** 1.20.5 起：菜单背景贴图，按 32 个界面像素平铺 */
export const MENU_BACKGROUND = 'minecraft:gui/inworld_menu_background';
export const MENU_TILE = 32;

/** 一行按钮：一个（整行）或两个（半行），用“ | ”隔开 */
export function parseRows(text: string): string[][] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .slice(0, MAX_ROWS)
    .map((l) =>
      l
        .split('|')
        .map((s) => s.trim())
        .slice(0, 2),
    )
    .map((cells) => (cells.length === 2 && cells[1] === '' ? [cells[0]!] : cells));
}

export interface ButtonBox {
  x: number;
  y: number;
  w: number;
  label: string;
  /** 第几个按钮（从 1 起，从左到右、从上到下） */
  index: number;
}

/** 格子的高：顶上一行 50 + 20，之后每行 4 + 20 */
export const gridHeight = (rows: number): number => (rows <= 0 ? 0 : FIRST_PAD + ROW_H + (rows - 1) * (CELL_PAD + ROW_H));

/**
 * 按钮的位置。界面宽高按游戏取整数；格子水平居中、竖直停在剩余空间的 1/4 处（向下取整）。
 * 半行的两个按钮各占一格（98 + 两边各 4），整行的按钮跨两格
 */
export function buttonBoxes(rows: readonly (readonly string[])[], guiW: number, guiH: number): ButtonBox[] {
  const x0 = Math.floor((guiW - GRID_W) / 2);
  const y0 = Math.floor((guiH - gridHeight(rows.length)) * GRID_ALIGN_Y);
  const out: ButtonBox[] = [];
  rows.forEach((cells, r) => {
    const y = y0 + FIRST_PAD + r * (CELL_PAD + ROW_H);
    if (cells.length === 1) out.push({ x: x0 + CELL_PAD, y, w: FULL_W, label: cells[0]!, index: out.length + 1 });
    else cells.forEach((label, c) => out.push({ x: x0 + CELL_PAD + c * (HALF_W + 2 * CELL_PAD), y, w: HALF_W, label, index: out.length + 1 }));
  });
  return out;
}

/** 放得下这个菜单要的界面大小（界面像素）：格子的宽，高取格子和标题里大的那个，再各留 4 */
export function neededSize(rows: number): { width: number; height: number } {
  return { width: GRID_W + 8, height: Math.max(gridHeight(rows), TITLE_Y + 9) + 8 };
}

export interface Beats {
  /** 光标移到按钮上（开始悬停）的时刻 */
  hoverAt: number;
  /** 按下的时刻（放声音）；不点击时是 null */
  clickAt: number | null;
}

/**
 * 停留阶段里的节拍：进入完成后 0.4 秒（停留太短时取停留的 1/4）开始悬停；点击在退出开始前 0.12 秒
 * （不早于悬停后 0.1 秒），游戏里按下按钮菜单就关上，所以紧接着就是退出
 */
export function beats(inEnd: number, outStart: number, click: boolean): Beats {
  const hold = Math.max(0, outStart - inEnd);
  const hoverAt = inEnd + Math.min(0.4, hold / 4);
  const clickAt = click ? Math.max(hoverAt + Math.min(0.1, hold / 4), outStart - 0.12) : null;
  return { hoverAt, clickAt };
}
