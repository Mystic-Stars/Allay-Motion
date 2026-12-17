// 035 片尾滚动的文字格式、版式和滚动（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/end-credits.md。

/** 行距 12 界面像素 */
export const LINE_H = 12;
/** 文字区宽 256，水平居中（游戏里标志也是这么宽）；两栏的条目以中线为界，左右各空 4 */
export const COLUMN_W = 256;
export const PAIR_GAP = 4;
/** 标志区 256 × 44，下面空到 100 才开始第一行字 */
export const LOGO_W = 256;
export const LOGO_H = 44;
export const LOGO_BLOCK = 100;
/** 背景：一块 64 界面像素平铺，跟着滚动、速度是文字的一半；亮度最多 96 / 255 */
export const BG_TILE = 64;
export const BG_SPEED = 0.5;
export const BG_BRIGHTNESS = 96 / 255;
/** 游戏里每刻滚 0.5 界面像素：10 界面像素每秒 */
export const GAME_SPEED = 10;
/** 名单的上边一开始就在画面高度的 70% 处（进入一结束就看得见第一行），不是游戏里那样从画面底下开始 */
export const START_FRACTION = 0.7;
/** 最多几行 */
export const MAX_LINES = 200;

export const HEADER_COLOR = '#FFFF55';
export const ROLE_COLOR = '#AAAAAA';
export const NAME_COLOR = '#FFFFFF';

/** 一行。字段齐全的同一个形状（打包后的 JS 收窄不了可辨识联合，见 docs/templates/batch-1.md）：name 只有两栏的条目用 */
export interface CreditLine {
  kind: 'header' | 'pair' | 'line' | 'blank';
  text: string;
  name: string;
}

/**
 * 文字的约定：“# ”开头是章节标题（居中、黄色）；“左 | 右”是两栏的条目（左边灰色右对齐到中线、右边白色从中线起）；
 * 其余是居中的白字；空行空一行。最多 200 行
 */
export function parseCredits(text: string): CreditLine[] {
  return text
    .split('\n')
    .slice(0, MAX_LINES)
    .map((raw): CreditLine => {
      const line = raw.trim();
      if (line === '') return { kind: 'blank', text: '', name: '' };
      if (line.startsWith('#')) return { kind: 'header', text: line.replace(/^#+\s*/, ''), name: '' };
      const bar = line.indexOf('|');
      if (bar >= 0) return { kind: 'pair', text: line.slice(0, bar).trim(), name: line.slice(bar + 1).trim() };
      return { kind: 'line', text: line, name: '' };
    });
}

/** 第 i 行的上边（相对文字区起点；有标志时先空出标志区） */
export const lineTop = (i: number, hasLogo: boolean): number => (hasLogo ? LOGO_BLOCK : 0) + i * LINE_H;

/** 整段内容的高（界面像素） */
export const contentHeight = (lines: number, hasLogo: boolean): number => lineTop(lines, hasLogo);

/**
 * 滚动距离：文字区的上边从画面高度的 70% 处（START_FRACTION）开始往上走。
 * fit 时速度按“最后一行在退出结束时刚好离开画面顶上”算；否则用 speed（界面像素每秒）。
 * 滚动从进入开始时算起，进入、退出阶段也在滚
 */
export function scrollSpeed(fit: boolean, speed: number, contentH: number, guiH: number, scrollTime: number): number {
  if (!fit) return Math.max(0, speed);
  return scrollTime > 0 ? (contentH + guiH * START_FRACTION) / scrollTime : 0;
}

export function scrollAt(t: number, start: number, speed: number): number {
  return Math.max(0, t - start) * speed;
}

/** 某一行在画面里看得见吗：上边 top（已经减去滚动距离）在 (−行高, 界面高) 之间 */
export const lineVisible = (top: number, guiH: number): boolean => top > -LINE_H && top < guiH;
