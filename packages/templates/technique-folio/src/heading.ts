import type { FontStyle } from '@allay/template-sdk';

// 牌头的方笔组合。横笔约八个单位，三道横笔之间各留五至六个单位的空隙。
// 先排直立笔画，斜切、挤出和光晕由同一个着色器处理，字距不随行高变化。
type Bar = readonly [x: number, y: number, width: number, height: number];
const left: Bar = [0, 0, 8, 35];
const right: Bar = [18, 0, 8, 35];
const foot: Bar = [0, 27, 25, 8];
const strokes: Record<string, { width: number; bars: readonly Bar[] }> = {
  E: { width: 25, bars: [left, [0, 0, 25, 8], [0, 14, 23, 7], foot] },
  L: { width: 24, bars: [left, [0, 27, 24, 8]] },
  M: { width: 35, bars: [left, [27, 0, 8, 35], [8, 5, 5, 12], [22, 5, 5, 12], [12, 13, 11, 10]] },
  N: { width: 26, bars: [left, right, [8, 5, 5, 12], [13, 13, 5, 10]] },
  T: { width: 27, bars: [[0, 0, 27, 8], [9, 8, 9, 27]] },
  A: { width: 26, bars: [[0, 4, 8, 31], [18, 4, 8, 31], [4, 0, 18, 8], [8, 14, 10, 7]] },
  X: { width: 26, bars: [[0, 0, 8, 13], [18, 0, 8, 13], [5, 10, 16, 11], [0, 19, 8, 16], [18, 19, 8, 16]] },
};

export function headingInk(text: string, font: FontStyle) {
  if (!text || font.family !== 'embedded:default' || !font.bold || font.italic || font.underline || font.strikethrough || font.outline) return null;
  const parts: { x: number; bars: readonly Bar[] }[] = [];
  let cursor = 0;
  for (const ch of text) {
    if (ch === ' ') { cursor += 17; continue; }
    const glyph = strokes[ch];
    if (!glyph) return null;
    parts.push({ x: cursor, bars: glyph.bars });
    cursor += glyph.width + 4;
  }
  if (!parts.length) return null;
  const width = cursor - 4;
  const height = 35;
  const data = new Uint8Array(width * height);
  for (const part of parts) {
    for (const [x, y, w, h] of part.bars) {
      for (let row = y; row < y + h; row++) {
        const start = row * width + part.x + x;
        data.fill(255, start, start + w);
      }
    }
  }
  return { width, height, data };
}
