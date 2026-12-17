import type { FontStyle, SetupContext } from '@allay/template-sdk';

// 一行占 40 像素，墨迹写入红通道。空行保留原索引，调用者负责释放返回的纹理。
export function makeTextAtlas(ctx: SetupContext, lines: readonly string[], font: FontStyle) {
  const width = 512, height = 40;
  const data = new Uint8Array(width * height * Math.max(1, lines.length) * 4);
  lines.forEach((text, row) => {
    if (!text.trim()) return;
    const glyph = ctx.text.rasterize({ text, size: 2, cells: 2, font, bold: row === 0 });
    const first = glyph.data.indexOf(1), last = glyph.data.lastIndexOf(1);
    if (first < 0) return;
    const y0 = Math.floor(first / glyph.width), h = Math.floor(last / glyph.width) - y0 + 1;
    for (let y = 0; y < height; y++) {
      const source = (y0 + Math.floor(y * h / height)) * glyph.width;
      for (let x = 0; x < width; x++) {
        const index = source + Math.floor(x * glyph.width / width);
        if (glyph.data[index]) data[4 * ((row * height + y) * width + x)] = 255;
      }
    }
  });
  const letters = new ctx.THREE.DataTexture(data, width, height * Math.max(1, lines.length), ctx.THREE.RGBAFormat);
  letters.needsUpdate = true;
  return letters;
}
