// 072 书页卡片的纯函数部分（docs/templates/written-book-card.md）：按行宽折行、页码文字、逐字写出的进度、弹出的动作。
import { LINES_PER_PAGE } from '../../_lib/src/item-book';

/**
 * 折行：每行不超过 maxWidth（字体像素）。width(ch) 是一个字的前进宽度（Mojangles 的前进宽度相加就是整行宽，没有字距调整）。
 * 照游戏的 StringSplitter：优先在空格处断（断开处的空格丢掉），一行里没有空格（中文）就在超出的那个字前面断；
 * 原文的换行保留，空行也算一行。最多 maxLines 行，多的丢掉
 */
export function wrapLines(text: string, maxWidth: number, width: (ch: string) => number, maxLines = LINES_PER_PAGE): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    const chars = Array.from(para);
    if (chars.length === 0) out.push('');
    let line: string[] = [];
    let w = 0;
    let lastSpace = -1;
    for (const ch of chars) {
      const cw = width(ch);
      if (w + cw > maxWidth && line.length > 0) {
        if (ch === ' ') {
          out.push(line.join(''));
          line = [];
          w = 0;
          lastSpace = -1;
          continue;
        }
        if (lastSpace >= 0) {
          out.push(line.slice(0, lastSpace).join(''));
          line = line.slice(lastSpace + 1);
        } else {
          out.push(line.join(''));
          line = [];
        }
        w = line.reduce((s, c) => s + width(c), 0);
        lastSpace = line.lastIndexOf(' ');
      }
      line.push(ch);
      w += cw;
      if (ch === ' ') lastSpace = line.length - 1;
    }
    if (chars.length > 0) out.push(line.join(''));
  }
  return out.slice(0, maxLines);
}

/** 页码：把游戏翻译里的 %1$s、%2$s（也认 %s 按顺序）换成第几页、共几页 */
export function formatPageLabel(pattern: string, page: number, pages: number): string {
  let n = 0;
  return pattern.replace(/%(\d)\$s|%s/g, (_m, idx: string | undefined) => {
    const i = idx ? Number(idx) : ++n;
    return String(i === 1 ? page : i === 2 ? pages : '');
  });
}

/** 署名：把 %1$s（或 %s）换成作者名 */
export const formatAuthor = (pattern: string, author: string): string => pattern.replace(/%1\$s|%s/, author);

/**
 * 写到第几个字（各行的字数连起来数）：停留开始后按 speed 字每秒写，
 * 写不完时自动加快，保证在停留的 85% 处写完（停留太短时一下全出来）
 */
export function writtenChars(t: number, holdStart: number, holdLength: number, total: number, speed: number): number {
  if (t < holdStart || total <= 0) return 0;
  const minSpeed = holdLength > 0 ? total / (0.85 * holdLength) : Number.POSITIVE_INFINITY;
  const s = Math.max(speed, minSpeed);
  return Math.min(total, Math.floor((t - holdStart) * s + 1e-9));
}

/** 写到第 written 个字时每一行露出几个字 */
export function lineReveal(lengths: readonly number[], written: number): number[] {
  let rest = written;
  return lengths.map((n) => {
    const k = Math.min(n, Math.max(0, rest));
    rest -= n;
    return k;
  });
}

/** 弹出：进入时从 0.85 倍放大到 1（回弹由缓动给），退出时缩到 0.95；不透明度两头线性 */
export const popScale = (inK: number, outK: number): number => (0.85 + 0.15 * inK) * (1 - 0.05 * outK);
