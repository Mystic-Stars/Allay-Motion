// T-TXT-INK：取字形的像素（ctx.text.rasterize，docs/04-templates.md 4.5），位图字体的部分。
// 引擎测试 T-TXT-INK-ENG（tests/engine/m2.spec.ts）走 ctx 和字体选择。
import { describe, expect, it } from 'vitest';
import { createText, rasterizeInk, stackGlyphSource, type ResolvedStyle } from '../../packages/engine/src/text';
import type { FontPayload, TextBitmap } from '../../packages/template-sdk/src/index';

/** 4 个 8 × 8 的格子：A B C D 的墨迹宽 1、2、3、4 列，第 r 行到第 6 行有墨（A 从 0 行、B 从 1 行……） */
function font(): FontPayload {
  const data = new Uint8Array(16 * 16 * 4);
  for (let c = 0; c < 4; c++) {
    const cx = (c % 2) * 8;
    const cy = Math.floor(c / 2) * 8;
    for (let y = c; y < 7; y++) for (let x = 0; x <= c; x++) data.set([255, 255, 255, 255], ((cy + y) * 16 + cx + x) * 4);
  }
  return { kind: 'font', providers: [{ type: 'space', advances: [[0x20, 4]] }, { type: 'bitmap', ascent: 7, height: 8, rows: [[0x41, 0x42], [0x43, 0x44]], image: { width: 16, height: 16, data } }], skipped: [] };
}
const source = stackGlyphSource(font());
const PLAIN: ResolvedStyle = { bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline: null };
const none = () => undefined;
const rows = (b: TextBitmap) => Array.from({ length: b.height }, (_, y) => Array.from(b.data.subarray(y * b.width, (y + 1) * b.width)).join(''));

describe('T-TXT-INK 取字形的像素', () => {
  it('T-TXT-INK-1 每个字体像素一格：墨迹按字形，前进宽度里的 1 列间距是空的；宽高和 text.create 的内容框一致', () => {
    const b = rasterizeInk({ text: 'AB', size: 3 }, source, none, PLAIN, 1);
    // A：第 0 列、第 0–6 行；B：第 2、3 列、第 1–6 行；前进宽度 2、3，共 5 列
    expect(rows(b)).toEqual(['10000', ...Array(6).fill('10110'), '00000']);
    const obj = createText({ text: 'AB', size: 3 }, source, none, []);
    expect([b.width * 3, b.height * 3]).toEqual([obj.width, obj.height]);
  });

  it('T-TXT-INK-2 cells 2：每个字体像素 2 × 2 格，内容同 cells 1 放大一倍', () => {
    const a = rasterizeInk({ text: 'AB\nDC', size: 1, align: 'center' }, source, none, PLAIN, 1);
    const f = rasterizeInk({ text: 'AB\nDC', size: 1, align: 'center' }, source, none, PLAIN, 2);
    expect([f.width, f.height]).toEqual([a.width * 2, a.height * 2]);
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) expect(f.data[y * f.width + x]).toBe(a.data[(y >> 1) * a.width + (x >> 1)]);
  });

  it('T-TXT-INK-3 粗体、删除线算墨；阴影、描边不算；分段的颜色不影响', () => {
    const bold = rasterizeInk({ text: 'A', size: 1 }, source, none, { ...PLAIN, bold: true, shadow: true }, 1);
    // 粗体：第二遍右移 1 列，前进宽度 2 + 1
    expect(rows(bold).slice(0, 7)).toEqual(Array(7).fill('110'));
    const outlined = rasterizeInk({ text: 'A', size: 1 }, source, none, { ...PLAIN, outline: '#000000' }, 1);
    expect(rows(outlined)).toEqual([...Array(7).fill('10'), '00']);
    const strike = rasterizeInk({ text: 'D', size: 1 }, source, none, { ...PLAIN, strikethrough: true }, 2);
    // 删除线在基线上方 3.5–2.5 个字体像素：第 7 个子像素行，从字形左边 1 个字体像素（内容框外，截掉）到前进宽度末尾
    expect(rows(strike)[7]).toBe('1111111111');
    const spans = rasterizeInk({ text: [{ text: 'A', color: '#FF0000' }, { text: 'B', color: '#0000FF' }], size: 1 }, source, none, PLAIN, 1);
    expect(rows(spans)).toEqual(rows(rasterizeInk({ text: 'AB', size: 1 }, source, none, PLAIN, 1)));
  });

  it('T-TXT-INK-4 缺字形照 text.create 报警告；没有字形时是空白', () => {
    const warnings: string[] = [];
    const b = rasterizeInk({ text: 'AZ', size: 1 }, source, (m) => warnings.push(m), PLAIN, 1);
    expect(warnings).toEqual(['text: 1 character(s) have no glyph in any font (U+005A)']);
    expect(rows(b)[0]).toBe('10');
  });
});
