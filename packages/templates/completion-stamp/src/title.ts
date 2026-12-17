import type { Gui } from '../../_lib/src/gui-kit';

// 顶部类别使用五行方头字，B 和 E 的中横不与竖笔叠色。
const caps: Record<string, readonly number[]> = {
  O: [31, 27, 27, 27, 31], B: [30, 27, 30, 27, 30], J: [3, 3, 27, 27, 14],
  E: [31, 24, 30, 24, 31], C: [14, 27, 24, 27, 14], T: [31, 4, 4, 4, 4],
  I: [1, 1, 1, 1, 1], V: [17, 17, 27, 14, 4]
};
export const category = [
  [75.2, 5.6], [82.3, 5.6], [89.5, 5.5], [97.1, 5.4], [104.3, 5.7],
  [111.4, 5.9], [119.2, 1.94], [122.85, 5.9], [129.65, 5.47]
] as const;

export function blockTag(gui: Gui, text: string, index: number) {
  const [, width] = category[index]!;
  const layer = gui.quads(10, null, 130);
  const stops = text === 'I' ? [0, 1] : text === 'T' ? [0, .16, .333, .667, .84, 1]
    : text === 'V' ? [0, .261, .386, .614, .739, 1] : [0, .166, .33, .67, .834, 1];
  draw(layer, caps[text]!, stops, [0, 1.04, 1.68, 2.59, 3.22, 4.28], width, '#FFCB40');
  return layer;
}

// 从左上角量出字宽和横竖笔，M 比相邻字多五像素。内孔处不叠加半透明笔画。
const marks: Record<string, readonly number[]> = {
  C: [31, 24, 24, 24, 31],
  O: [31, 27, 27, 27, 31],
  M: [99, 119, 127, 107, 99],
  P: [31, 27, 31, 24, 24],
  L: [24, 24, 24, 24, 31],
  E: [31, 24, 30, 24, 31],
  T: [31, 4, 4, 4, 4]
};
export const positions = [75.35, 87.26, 100.58, 118.39, 131.29, 143.28, 156.45, 169.38] as const;
export function blockTitle(gui: Gui, text: string, ink: string) {
  const rows = marks[text]!;
  const width = text === 'M' ? 15.1 : text === 'C' ? 9.73 : text === 'L' ? 9.84 : 10.62;
  const layer = gui.quads(10, null, 130);
  const heights = [0, 3.27, 6.48, 9.69, 12.94, 16.2];
  // T 的竖笔占字宽约四成，M 在第三行合拢后仍有一小段下伸的中笔。
  const stops = text === 'T' ? [0, .15, .298, .702, .85, 1]
    : text === 'M' ? [0, .16, .29, .416, .584, .71, .84, 1]
    : [0, .21, .399, .601, .793, 1];
  draw(layer, rows, stops, heights, width, ink);
  return { object: layer.object, width, dispose: layer.dispose };
}
function draw(layer: ReturnType<Gui['quads']>, rows: readonly number[], stops: number[], heights: number[], width: number, ink: string) {
  const columns = stops.length - 1;
  const half = heights[heights.length - 1]! / 2;
  let i = 0;
  for (const [y, mask] of rows.entries()) {
    let start = -1;
    for (let x = 0; x <= columns; x++) {
      const fill = x < columns && (mask & (1 << (columns - 1 - x))) !== 0;
      if (fill && start === -1) start = x;
      if (!fill && start !== -1) {
        layer.rect(i, (stops[start]! - .5) * width, heights[y]! - half, (stops[x]! - stops[start]!) * width, heights[y + 1]! - heights[y]!);
        layer.color(i++, ink);
        start = -1;
      }
    }
  }
  layer.commit();
}
