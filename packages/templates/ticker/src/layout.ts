// 滚动横幅的版式和运动公式（纯函数，T-TPL-C079 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/ticker.md。

/** 文字上下各留的界面像素；横幅的高 = 行高 + 2 × PAD_Y */
export const PAD_Y = 3;
/** 横幅朝画面内的一侧有一条 1 像素的强调色细线 */
export const STRIPE = 1;
/** 左侧标签的文字左右各留的界面像素 */
export const LABEL_PAD_X = 5;
/** 文字和分隔符之间的空格数（每边） */
export const GAP_SPACES = 3;
/** 最多滚几遍（loops 的上限） */
export const MAX_LOOPS = 10;

export type Edge = 'top' | 'bottom';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const cubicOut = (x: number) => 1 - (1 - x) ** 3;
const cubicIn = (x: number) => x ** 3;

/** 横幅（不含细线）的上边：贴上沿时是 0，贴下沿时是 界面高 − 横幅高 */
export function barTop(edge: Edge, guiHeight: number, barHeight: number): number {
  return edge === 'top' ? 0 : guiHeight - barHeight;
}

/**
 * 横幅藏在画面外的比例（0 完全在画面里，1 连细线一起完全出画）。
 * 进入：整段时间里三次缓出地滑进来；退出：前 30% 先收标签，之后三次缓入地滑出去。
 */
export function hiddenFraction(pIn: number, pOut: number): number {
  return Math.max(1 - cubicOut(clamp01(pIn)), cubicIn(clamp01((pOut - 0.3) / 0.7)));
}

/** 标签横向展开的比例：横幅滑到四成后从左往右展开；退出的前一半收回 */
export function labelOpen(pIn: number, pOut: number): number {
  return Math.min(cubicOut(clamp01((pIn - 0.4) / 0.6)), 1 - cubicIn(clamp01(pOut / 0.5)));
}

/** 滚过的距离（界面像素）：滚动从 start 开始，之前是 0 */
export function scrolled(t: number, start: number, speed: number): number {
  return t <= start ? 0 : (t - start) * speed;
}

/**
 * 连续循环：一整块文字（周期 period，不小于可见宽度）首尾相接地排，第 j 块的左边在 right + j × period − s。
 * 只要两个文字对象：返回这一刻还没完全滚出左边的第一块的序号 j0（j0 和 j0 + 1 两块就盖住了可见的宽度）。
 * 第 0 块之前没有东西：文字从右边滚进来。
 */
export function firstCopy(s: number, viewWidth: number, period: number): number {
  if (period <= 0) return 0;
  return Math.max(0, Math.floor((s - viewWidth) / period));
}

/** 第 j 块（或第 j 遍）文字的左边 */
export function copyLeft(j: number, right: number, period: number, s: number): number {
  return right + j * period - s;
}

/** 一块文字要重复几遍才不短于可见宽度（至少 1 遍） */
export function repeatsFor(viewWidth: number, unitWidth: number): number {
  return Math.max(1, Math.ceil(viewWidth / Math.max(1e-6, unitWidth)));
}

/**
 * 滚 n 遍时的速度：停留结束时最后一遍的末尾正好滚到可见区的左边。
 * 走的路 = 可见宽度 + (n − 1) 个周期 + 最后一遍的宽度（不带分隔符）。
 */
export function loopsSpeed(n: number, viewWidth: number, period: number, lastWidth: number, time: number): number {
  const distance = viewWidth + Math.max(0, n - 1) * period + lastWidth;
  return distance / Math.max(1e-3, time);
}
