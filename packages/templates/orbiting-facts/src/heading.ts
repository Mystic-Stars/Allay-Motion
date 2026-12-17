import type { FontStyle } from '@allay/template-sdk';

// 默认方头字的笔画由矩形组成。字腹的窄孔、底部缺口和左右留白都按字面坐标定义。
type Stroke = readonly [number, number, number, number];
const strokes: Record<string, readonly Stroke[]> = {
  B: [[0, 0, 16, 35], [16, 0, 22, 8], [16, 13, 21, 8], [16, 26, 22, 9], [24, 5, 15, 10], [23, 18, 16, 12]],
  L: [[0, 0, 16, 35], [16, 26, 23, 9]],
  A: [[0, 0, 16, 35], [23, 0, 16, 35], [16, 0, 7, 8], [16, 17, 7, 9]],
  D: [[0, 0, 16, 35], [16, 0, 20, 9], [16, 25, 20, 10], [23, 4, 16, 27]],
  E: [[0, 0, 16, 35], [16, 0, 23, 8], [16, 12, 23, 10], [16, 26, 23, 9]],
  G: [[0, 0, 16, 35], [16, 0, 23, 8], [16, 26, 23, 9], [20, 14, 19, 8], [27, 20, 12, 6]],
  O: [[0, 0, 16, 35], [23, 0, 16, 35], [16, 0, 7, 8], [16, 26, 7, 9]],
  I: [[0, 0, 16, 35]],
  N: [[0, 0, 13, 35], [26, 0, 13, 35], [12, 5, 6, 13], [17, 12, 6, 13], [22, 19, 5, 12]],
};

export function blockHeading(text: string, font: FontStyle) {
  if ((text !== 'GOBLIN' && text !== 'BLADE') || font.family !== 'embedded:default' || !font.bold ||
    font.italic || font.underline || font.strikethrough || font.outline) return null;
  const width = text.length * 42 - 3 - (text.includes('I') ? 23 : 0);
  const height = 35;
  const data = new Uint8Array(width * height);
  let offset = 0;
  for (const letter of text) {
    for (const [x, y, w, h] of strokes[letter]!) {
      for (let j = y; j < y + h; j++) {
        const start = j * width + offset + x;
        data.fill(255, start, start + w);
      }
    }
    offset += letter === 'I' ? 19 : 42;
  }
  return { width, height, data };
}
