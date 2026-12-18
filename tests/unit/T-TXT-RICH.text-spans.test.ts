// T-TXT-RICH：一段文字里多种颜色和样式（ctx.text.create 的 text 给分段数组，docs/04-templates.md 4.5 TextSpan），含乱码字（§k）。
// 字形用脚本拼的位图字体（每个字形是宽度不同的实心块）。像素级的引擎测试是 T-TXT-RICH-ENG（tests/engine/m2.spec.ts）。
import { describe, expect, it } from 'vitest';
import type { FontPayload } from '../../packages/template-sdk/src/index';
import { createText, hasObfuscated, rasterizeText, resolveStyle, stackGlyphSource, SUB, textGeometry, textRuns, type ResolvedStyle } from '../../packages/engine/src/text';
import type { TextSpan } from '../../packages/template-sdk/src/index';

/** 16 × 16 个 8 × 8 的格子：字符 c 的墨迹宽 1 + (c mod 5)，从第 floor(c / 5) mod 4 行画到第 6 行（基线以上）：同宽的字形很多，形状又各不相同 */
function font(): FontPayload {
  const data = new Uint8Array(128 * 128 * 4);
  for (let c = 0; c < 256; c++) {
    const w = 1 + (c % 5);
    const cx = (c % 16) * 8;
    const cy = Math.floor(c / 16) * 8;
    for (let y = Math.floor(c / 5) % 4; y < 7; y++) for (let x = 0; x < w; x++) data.set([255, 255, 255, 255], ((cy + y) * 128 + cx + x) * 4);
  }
  const rows = Array.from({ length: 16 }, (_, r) => Array.from({ length: 16 }, (_, c) => (r * 16 + c === 0x20 ? 0 : r * 16 + c)));
  return { kind: 'font', providers: [{ type: 'space', advances: [[0x20, 4]] }, { type: 'bitmap', ascent: 7, height: 8, rows, image: { width: 128, height: 128, data } }], skipped: [] };
}
const source = stackGlyphSource(font());
const PLAIN: ResolvedStyle = { bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline: null };
const none = () => undefined;

/** 栅格里 (x, y)（子像素，含 pad）的 RGBA */
function px(r: { pixels: Uint8Array; width: number; pad: number }, x: number, y: number): number[] {
  const W = r.width + 2 * r.pad;
  return Array.from(r.pixels.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
}

describe('T-TXT-RICH 分段文字', () => {
  it('T-TXT-RICH-1 一段、或几段同样式的分段，和整段字符串逐字节相同', () => {
    for (const style of [PLAIN, { ...PLAIN, bold: true, shadow: true }, { ...PLAIN, italic: true, underline: true, outline: '#102030' }]) {
      const s = rasterizeText('Ab cd\nEf', source, 0, 'center', none, style, '#FF8040');
      for (const spans of [[{ text: 'Ab cd\nEf' }], [{ text: 'Ab' }, { text: ' c' }, { text: 'd\nE' }, { text: 'f' }]]) {
        const r = rasterizeText(textRuns(spans, style, '#FF8040'), source, 0, 'center', none, style, '#FF8040');
        expect(Array.from(r.pixels)).toEqual(Array.from(s.pixels));
        expect([r.width, r.height, r.lines]).toEqual([s.width, s.height, s.lines]);
        const gs = textGeometry(s, 3, 'center', style.italic);
        const gr = textGeometry(r, 3, 'center', style.italic);
        expect(Array.from(gr.getAttribute('position').array)).toEqual(Array.from(gs.getAttribute('position').array));
      }
    }
  });

  it('T-TXT-RICH-2 各段各用自己的颜色；阴影按各段颜色的 1/4；段里没写的取整段的', () => {
    const runs = textRuns([{ text: 'AA', color: '#FF0000' }, { text: 'AA' }], { ...PLAIN, shadow: true }, '#00FF00');
    const r = rasterizeText(runs, source, 0, 'left', none, { ...PLAIN, shadow: true }, '#00FF00');
    // 'A'（0x41）墨迹宽 1 + 65 mod 5 = 1 个字体像素，前进宽度 2
    // 墨迹的最后一行（第 6 行）
    const top = r.pad + 6 * SUB;
    expect(px(r, r.pad, top)).toEqual([255, 0, 0, 255]);
    expect(px(r, r.pad + 4 * SUB, top)).toEqual([0, 255, 0, 255]);
    // 阴影：右下偏 1 个字体像素
    expect(px(r, r.pad + SUB, top + SUB)).toEqual([63, 0, 0, 255]);
    expect(px(r, r.pad + 5 * SUB, top + SUB)).toEqual([0, 63, 0, 255]);
  });

  it('T-TXT-RICH-3 粗体按段算前进宽度；断行跨段（在别的段的空格处断）', () => {
    const a = rasterizeText(textRuns([{ text: 'AA', bold: true }, { text: 'AA' }], PLAIN, '#FFFFFF'), source, 0, 'left', none, PLAIN);
    // 'A' 前进宽度 2 个字体像素，粗体加 1
    expect(a.width).toBe((3 + 3 + 2 + 2) * SUB);
    const wrapped = rasterizeText(textRuns([{ text: 'AAAA ', color: '#FF0000' }, { text: 'AAAA' }], PLAIN, '#FFFFFF'), source, 10, 'left', none, PLAIN);
    expect(wrapped.lines).toHaveLength(2);
    expect(wrapped.width).toBe(8 * SUB);
  });

  it('T-TXT-RICH-4 斜体只错切斜体的段：一行切成两块，非斜体那块不偏', () => {
    const style = PLAIN;
    const r = rasterizeText(textRuns([{ text: 'AAA' }, { text: 'AAA', italic: true }], style, '#FFFFFF'), source, 0, 'left', none, style);
    expect(r.italics).toEqual([[{ x0: 0, x1: r.pad + 6 * SUB, italic: false }, { x0: r.pad + 6 * SUB, x1: r.width + 2 * r.pad, italic: true }]]);
    const g = textGeometry(r, 1, 'left', false);
    const pos = Array.from(g.getAttribute('position').array);
    expect(pos.length).toBe(2 * 4 * 3);
    // 第一块（非斜体）的左上、左下 x 相同；第二块（斜体）的左上比左下偏右
    expect(pos[0]).toBe(pos[3]);
    expect(pos[12]).not.toBe(pos[15]);
    // 全斜体、全不斜体仍是原来的一块
    expect(textGeometry(rasterizeText('AAA', source, 0, 'left', none, style), 1, 'left', false).getAttribute('position').count).toBe(4);
  });

  it('T-TXT-RICH-5 乱码字：每刻换一次同宽字形，只由 t 和种子决定；排版不变；非乱码段不变', () => {
    const tickers: ((t: number) => void)[] = [];
    const owned: unknown[] = [];
    const spans: TextSpan[] = [{ text: 'Hello ' }, { text: 'world', obfuscated: true }];
    const obj = createText({ text: spans, size: 1 }, source, none, owned as never[], undefined, { seed: 7, tickers });
    const plain = createText({ text: 'Hello world', size: 1 }, source, none, [] as never[]);
    expect([obj.width, obj.height]).toEqual([plain.width, plain.height]);
    expect(tickers).toHaveLength(1);
    const tex = owned[0] as { image: { data: Uint8Array }; version: number };
    const at = (t: number) => {
      tickers[0]!(t);
      return Array.from(tex.image.data);
    };
    const t0 = at(0);
    const v = tex.version;
    expect(at(0.049)).toEqual(t0);
    expect(tex.version).toBe(v);
    const t1 = at(0.05);
    expect(t1).not.toEqual(t0);
    const t5 = at(0.25);
    expect([at(0.05), at(0), at(0.25)]).toEqual([t1, t0, t5]);
    // 换种子，同一刻的字形不同
    const other: ((t: number) => void)[] = [];
    const owned2: unknown[] = [];
    createText({ text: spans, size: 1 }, source, none, owned2 as never[], undefined, { seed: 8, tickers: other });
    other[0]!(0.05);
    expect(Array.from((owned2[0] as { image: { data: Uint8Array } }).image.data)).not.toEqual(t1);
    // 没有乱码字的段：一个 ticker 都不注册
    const quiet: ((t: number) => void)[] = [];
    createText({ text: [{ text: 'Hello' }], size: 1 }, source, none, [] as never[], undefined, { seed: 7, tickers: quiet });
    expect(quiet).toHaveLength(0);
    expect(hasObfuscated(spans)).toBe(true);
    expect(hasObfuscated('x')).toBe(false);
  });

  it('T-TXT-RICH-6 参数检查：超过 1000 段 RangeError；段不是带 text 的对象 TypeError；不合法的颜色用整段的；样式字段 font 对象优先、段再覆盖', () => {
    expect(() => textRuns(Array.from({ length: 1001 }, () => ({ text: 'a' })), PLAIN, '#FFFFFF')).toThrow(RangeError);
    expect(() => textRuns([{ text: 1 }], PLAIN, '#FFFFFF')).toThrow(TypeError);
    expect(() => textRuns(['a'], PLAIN, '#FFFFFF')).toThrow(TypeError);
    expect(textRuns([{ text: 'a', color: 'red' }], PLAIN, '#123456')[0]!.color).toBe('#123456');
    const st = resolveStyle({ text: '', size: 1, bold: false, font: { family: 'minecraft:default', bold: true } }).style;
    expect(textRuns([{ text: 'a' }, { text: 'b', bold: false }], st, '#FFFFFF').map((r) => r.bold)).toEqual([true, false]);
    // 整段最多 10000 个字符
    expect(textRuns([{ text: 'a'.repeat(6000) }, { text: 'b'.repeat(6000) }], PLAIN, '#FFFFFF').map((r) => r.text.length)).toEqual([6000, 4000]);
  });
});
