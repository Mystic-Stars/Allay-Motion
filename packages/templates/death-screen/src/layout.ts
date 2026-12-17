// 033 死亡画面的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/death-screen.md。

/** 整屏的竖直渐变（ARGB）：上 0x60500000、下 0xA0803030 */
export const GRADIENT_TOP = 0x60500000;
export const GRADIENT_BOTTOM = 0xa0803030;
/** 标题放大 2 倍，上边在 y = 60（放大前 30） */
export const TITLE_SCALE = 2;
export const TITLE_Y = 60;
/** 死因、分数两行的上边 */
export const CAUSE_Y = 85;
export const SCORE_Y = 100;
/** 两个按钮：宽 200，左边在 w/2 − 100，上边在 h/4 + 72 和 h/4 + 96 */
export const BUTTON_W = 200;
export const BUTTON_OFFSETS = [72, 96] as const;
/** 按钮在界面打开后 20 刻（1 秒）才可用 */
export const ENABLE_DELAY = 1;
/** 最多几个按钮 */
export const MAX_BUTTONS = 2;

export interface ButtonBox {
  x: number;
  y: number;
}

/** 第 i 个按钮的左上角；界面宽高是整数，除法向下取整（同游戏） */
export function buttonBox(i: number, guiW: number, guiH: number): ButtonBox {
  return { x: Math.floor(guiW / 2) - BUTTON_W / 2, y: Math.floor(guiH / 4) + BUTTON_OFFSETS[Math.min(i, BUTTON_OFFSETS.length - 1)]! };
}

/** 放得下这个界面要的大小（界面像素）：宽是按钮加两边各 4；高要让第二个按钮整个在画面里（h/4 + 116 ≤ h）再留 4 */
export const NEEDED_W = BUTTON_W + 8;
export const NEEDED_H = 160;

export interface Beats {
  /** 界面打开（死亡）的时刻：死亡音效在这里 */
  open: number;
  /** 按钮变成可用的时刻 */
  enableAt: number;
  /** 开始悬停的时刻；不悬停时是 null */
  hoverAt: number | null;
  /** 点下的时刻；不点时是 null */
  clickAt: number | null;
}

/**
 * 节拍：界面在进入开始时打开；按钮在打开后 1 秒（停留阶段放不下时压到停留的一半）才可用；
 * 可用后 0.5 秒（压到剩余时间的 1/3）开始悬停；点击在退出开始前 0.15 秒，不早于悬停后 0.1 秒
 */
export function beats(inStart: number, inEnd: number, outStart: number, hover: boolean, click: boolean): Beats {
  const enableAt = Math.min(inStart + ENABLE_DELAY, inEnd + Math.max(0, outStart - inEnd) / 2);
  const rest = Math.max(0, outStart - enableAt);
  const hoverAt = hover ? enableAt + Math.min(0.5, rest / 3) : null;
  const clickAt = hover && click && hoverAt !== null ? Math.max(hoverAt + Math.min(0.1, rest / 3), outStart - 0.15) : null;
  return { open: inStart, enableAt, hoverAt, clickAt };
}
