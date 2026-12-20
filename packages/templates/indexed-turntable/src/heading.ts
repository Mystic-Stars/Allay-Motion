import type { FontStyle, SetupContext } from '@allay/template-sdk';
import type { Gui } from '../../_lib/src/gui-kit';

// 只给常规游戏字形做展示粗体。直接把三笔挤在五格内加粗会堵住 m 的字腔。
// 从宿主实时取细体，先展开笔画间距再加粗。用户字体、缺字和特殊样式走普通排字。
export function displayLetter(ctx: SetupContext, gui: Gui, font: FontStyle, ch: string, size: number) {
  if (font.family !== 'embedded:default' && font.family !== 'minecraft:default') return null;
  if (!font.bold || font.italic || font.underline || font.strikethrough || font.outline || !/^[ItemNa]$/u.test(ch)) return null;
  const ink = ctx.text.rasterize({ text: ch, size, cells: 1, align: 'left', font: { ...font, bold: false, shadow: false } });
  const narrow = ch === 'I' || ch === 't';
  if (ink.height !== 8 || ink.width !== (narrow ? 4 : 6)) return null;
  const cols = ch === 'N' || ch === 'm' ? 7 : ch === 't' ? 5 : 6;
  const strokes: { x: number; y: number; width: number }[] = [];
  for (let y = 0; y < 7; y++) {
    // 提高小写字母的字身，保留横笔的厚度和各字共用的基线。
    let sy = y;
    if (ch === 'e' || ch === 'a' || ch === 'm') {
      const repeat = ch === 'e' ? 3 : ch === 'a' ? 5 : 4;
      if (y > 0 && y < repeat) sy++;
    }
    if (ch === 't' && (y === 1 || y === 2)) sy = 3 - y;
    if (ch === 'N') sy = Math.min(y, 6 - y);
    const row = ink.data.subarray(sy * ink.width, (sy + 1) * ink.width);
    const bits = new Uint8Array(cols);
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let start = x, width = 2;
      if (ch === 'I') {
        start++;
        if (row[0] && row[2]) { start = 0; width = cols; }
      } else if (ch === 't' && sy === 6) {
        width++;
      } else if (ch === 'm' || ch === 'N') {
        start = Math.round(x * 1.25);
        if (x > 0 && x < 4) {
          if (ch === 'N') {
            // 让对角笔和两根直笔连通，以下半边与上半边中心对称。
            width = Math.min(3, x);
            start = y > 3 ? cols - width - 2 : 2;
          } else if (y === 1) {
            start = x === 1 ? 1 : 4;
          } else {
            start = 2;
            width = 3;
          }
        }
      }
      bits.fill(1, start, start + width);
    }
    if (ch === 'm' && y === 5 && ink.data[4 * ink.width + 2]) bits[3] = 1;
    for (let x = 0; x < cols;) {
      if (!bits[x]) { x++; continue; }
      const first = x;
      while (bits[x]) x++;
      strokes.push({ x: first, y, width: x - first });
    }
  }
  if (!strokes.length) return null;
  const layer = gui.quads(strokes.length * 2, null);
  for (const [i, s] of strokes.entries()) {
    const x = (s.x - (cols + 1) / 2) * size;
    const y = (s.y - 4) * size;
    layer.rect(i, x + 6.5, y + 6.5, s.width * size, size);
    layer.color(i, '#040800');
    layer.rect(i + strokes.length, x, y, s.width * size, size);
    layer.color(i + strokes.length, '#45FD00');
  }
  layer.commit();
  return { object: layer.object, width: (cols + 1) * size, setOpacity: layer.setOpacity, dispose: layer.dispose };
}
