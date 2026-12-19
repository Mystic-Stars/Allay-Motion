import type { FontStyle } from '@allay/template-sdk';

// 八行方笔，横划两格，窄 I 和开口 C 单独留白。字孔只用普通几何形状。
const strokes: Record<string, readonly string[]> = {
  A: ['11111','11111','11011','11011','11011','11111','11011','11011'],
  C: ['11111','11111','11000','11000','11000','11000','11111','11111'],
  D: ['11110','11111','11011','11011','11011','11011','11111','11110'],
  E: ['11111','11111','11000','11111','11111','11000','11111','11111'],
  G: ['11111','11111','11000','11000','11111','11011','11111','11111'],
  H: ['110011','110011','110011','111111','111111','110011','110011','110011'],
  I: ['11','11','11','11','11','11','11','11'],
  L: ['11000','11000','11000','11000','11000','11000','11111','11111'],
  N: ['110011','111011','111011','111111','111111','110111','110111','110011'],
  O: ['11111','11111','11011','11011','11011','11011','11111','11111'],
  R: ['11111','11111','11011','11110','11111','11011','11011','11011'],
  S: ['11111','11111','11000','11111','11111','00011','11111','11111'],
};

export function lettering(text: string, font: FontStyle) {
  if (font.family !== 'embedded:default' || !font.bold || font.italic || font.underline || font.strikethrough || font.outline) return null;
  if (text !== 'HIGHLANDS' && text !== 'HARDCORE') return null;
  return Array.from(text, ch => {
    const rows = strokes[ch]!;
    const ink = (x: number, y: number) => rows[y]?.[x] === '1';
    return { ink, w: rows[0]!.length, h: rows.length };
  });
}

// 稳态首笔相对竖直方向倾斜约 21°。上、下沿分别内收、放开同一比例。
export const PERSPECTIVE = .067;

// 透视沿字心向内收。横移由当前字距决定，避免拉开时侧壁还停在静止字距。
export function letterTransform(center: number, height: number, spacing: number, depth: number) {
  const x = center * spacing;
  const slope = -2 * PERSPECTIVE * x / height;
  // 后沿下移也会引起横移，在这里抵消。最厚预设限制收分，防止反穿。
  const retreat = Math.min(.0096, .21 / depth);
  return { x, slope, zSlope: x * retreat - slope * .91 };
}

// 两端宽 H 和窄 I 有独立字宽，其他文字仍按实际字形排。这里的单位是字格。
export function advance(text: string, index: number, cells: number) {
  if (text !== 'HIGHLANDS') return cells;
  return [7.7, 2, 5.9, 5, 5, 5, 5.1, 5, 5][index] ?? cells;
}

export function gradientAt(row: number, lines: number) {
  return Math.min(1, Math.max(0, (row - .55) / Math.max(1, lines - 1.1)));
}
