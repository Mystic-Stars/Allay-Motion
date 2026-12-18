// 书（第 6 批加入，docs/templates/batch-6.md）：书与笔、成书的阅读界面（BookViewScreen）的纸页，book-flip、written-book-card 共用。
// gui/book.png 是 256 × 256 的图，左上 192 × 192 是一页书（皮面边框、左边的装订线），界面上画在 ((w − 192) / 2, 2)。
// 只用 ctx 给的东西；都是常量和纯函数，外加一个按“有贴图 → 纯色”取贴图的函数。
import type { SetupContext } from '@allay/template-sdk';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

/** 贴图 ID：1.20.1 到 26.x 都是这一张（凭记忆，26.1.2 对照过） */
export const BOOK_TEXTURE = 'minecraft:gui/book';
/** 贴图的逻辑边长 */
export const BOOK_ATLAS = 256;
/** 界面上画的那一块：左上 192 × 192 */
export const BOOK_SIZE = 192;
/** 这一块里不透明的部分（皮面的外沿）：x 20–166、y 1–180（26.1.2 对照过） */
export const BOOK_OPAQUE = [20, 1, 147, 180] as const;
/** 皮面以内的纸（不含装订线），整页铺满画面时取这一块：x 36–150、y 12–168（看贴图定的） */
export const BOOK_PAPER = [36, 12, 114, 156] as const;

/** 书页在界面上的上边（BookViewScreen 画在 y = 2） */
export const BOOK_TOP = 2;
/** 正文：左边 36、上边 32（相对界面，书页上边 2 → 书页里 30）、行高 9、每页 14 行、行宽 114（凭记忆） */
export const TEXT_LEFT = 36;
export const TEXT_TOP = 30;
export const LINE_HEIGHT = 9;
export const LINES_PER_PAGE = 14;
export const TEXT_WIDTH = 114;
/** 页码“第 1 页，共 N 页”：右边对齐到 148、上边 16（相对书页）、黑字不带阴影（凭记忆） */
export const PAGE_LABEL_RIGHT = 148;
export const PAGE_LABEL_TOP = 16;
/** 翻页按钮（23 × 13）：后一页在 (116, 157)、前一页在 (43, 157)（相对书页；界面上 y = 159，凭记忆） */
export const PAGE_FORWARD = [116, 157] as const;
export const PAGE_BACKWARD = [43, 157] as const;
export const PAGE_BUTTON_SIZE = [23, 13] as const;
/** 正文、页码的颜色：黑色（游戏里 0x000000），不带阴影 */
export const BOOK_INK = '#000000';

/** 没有素材时的颜色：皮面、纸（取贴图的大致颜色，凭眼看） */
export const LEATHER_PLAIN = '#6E3B22';
export const PAPER_PLAIN = '#F3EAD3';

/**
 * 贴图里一块区域 [x, y, w, h]（贴图像素）按 cover 裁到宽高比 aspect（宽 / 高）：居中、只裁不拉伸。
 * 返回 [u0, v0, u1, v1]，0–1，v 从上往下
 */
export function coverUv(region: readonly number[], aspect: number, atlas = BOOK_ATLAS): [number, number, number, number] {
  const [x = 0, y = 0, w = 1, h = 1] = region;
  let cw = w;
  let ch = h;
  if (w / h > aspect) cw = h * aspect;
  else ch = w / aspect;
  const cx = x + (w - cw) / 2;
  const cy = y + (h - ch) / 2;
  return [cx / atlas, cy / atlas, (cx + cw) / atlas, (cy + ch) / atlas];
}

/** 书页贴图；没有时 null（不记警告），调用方画纯色 */
export async function bookTexture(ctx: SetupContext): Promise<Texture | null> {
  return ctx.resources.texture(BOOK_TEXTURE, { optional: true });
}
