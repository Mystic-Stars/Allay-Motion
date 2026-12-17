import type { Gui } from '../../_lib/src/gui-kit';

// 标题按五段排布。七列中的左右竖笔各占三列，I 只有三列，L 收窄一列。
const letters: Record<string, readonly number[]> = {
  P: [127, 119, 127, 112, 112], O: [127, 119, 119, 119, 127],
  S: [127, 112, 127, 7, 127], I: [7, 7, 7, 7, 7],
  B: [126, 119, 126, 119, 127], L: [56, 56, 56, 56, 63],
  E: [127, 112, 126, 112, 127], D: [126, 119, 119, 119, 126],
  R: [127, 119, 126, 119, 119]
};

export function headingGlyph(gui: Gui, c: string, ink: string) {
  const rows = letters[c];
  if (!rows) return null;
  const columns = c === 'I' ? 3 : c === 'L' ? 6 : 7;
  const width = columns * 1.64;
  const mesh = gui.quads(20, null, 130);
  let part = 0;
  for (const shadow of [true, false]) {
    for (const [row, bits] of rows.entries()) {
      let first = -1;
      for (let x = 0; x <= columns; x++) {
        const on = x < columns && (bits >> (columns - x - 1)) & 1;
        if (on && first < 0) first = x;
        if (!on && first >= 0) {
          mesh.rect(part, first * 1.64 - width / 2 + (shadow ? 1.6 : 0), (row - 2.5) * 3.28 + (shadow ? 2.3 : 0), (x - first) * 1.64, 3.28);
          mesh.color(part++, shadow ? '#071507' : ink);
          first = -1;
        }
      }
    }
  }
  mesh.commit();
  return { object: mesh.object, width, dispose: mesh.dispose };
}
