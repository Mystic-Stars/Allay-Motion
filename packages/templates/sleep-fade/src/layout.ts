// 034 入睡的版式和渐暗曲线（界面像素、0–1）。纯函数，验收测试直接导入。依据见 docs/templates/sleep-fade.md。

/** 睡觉时的蒙层颜色：0x101020，游戏里最多盖到 220 / 255 */
export const SLEEP_COLOR = '#101020';
export const GAME_MAX_ALPHA = 220 / 255;
/** 进入阶段的前 85% 照游戏线性升到 220 / 255，最后 15% 再升到全不透明（剪辑点要盖满） */
export const GAME_PART = 0.85;

/** 进入阶段进度 p（0–1）时蒙层的不透明度：前 85% 照游戏，之后补到 1 */
export function sleepAlpha(p: number): number {
  const q = Math.min(1, Math.max(0, p));
  if (q <= GAME_PART) return (q / GAME_PART) * GAME_MAX_ALPHA;
  return GAME_MAX_ALPHA + ((q - GAME_PART) / (1 - GAME_PART)) * (1 - GAME_MAX_ALPHA);
}

/** “起床”按钮：200 宽，左边 w/2 − 100，上边 h − 40 */
export const BUTTON_W = 200;
export function leaveButton(guiW: number, guiH: number): { x: number; y: number } {
  return { x: Math.floor(guiW / 2) - BUTTON_W / 2, y: guiH - 40 };
}

/** 聊天输入框的底：(2, h − 14) 到 (w − 2, h − 2)，0x80000000；输入的文字从 (4, h − 12) 起 */
export function chatInput(guiW: number, guiH: number): { x: number; y: number; w: number; h: number; textX: number; textY: number } {
  return { x: 2, y: guiH - 14, w: guiW - 4, h: 12, textX: 4, textY: guiH - 12 };
}
export const CHAT_INPUT_ALPHA = 0x80 / 255;
/** 输入框的光标“_”每 300 毫秒亮灭一次 */
export const CURSOR_PERIOD = 0.3;
export const cursorOn = (t: number): boolean => Math.floor(Math.max(0, t) / CURSOR_PERIOD) % 2 === 0;

/** 动作栏文字的上边：h − 68 再往上 4，水平居中 */
export const actionbarTop = (guiH: number): number => guiH - 72;

/** 聊天栏里的一行（打开聊天时）：底 0x80000000 从 (2, h − 57) 起高 9，文字在 (4, h − 56) */
export function chatLine(guiH: number): { x: number; y: number; h: number; textX: number; textY: number } {
  return { x: 2, y: guiH - 57, h: 9, textX: 4, textY: guiH - 56 };
}

/** 放得下要的界面大小（界面像素）：按钮加两边，高要容下动作栏到按钮 */
export const NEEDED_W = BUTTON_W + 8;
export const NEEDED_H = 90;
