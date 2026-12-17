// T-TXT-OUT：文字描边的四方向选项（ctx.text.create 的 outlineDirections，docs/04-templates.md 4.5）。
// 游戏画经验等级数字是上下左右各偏 1 个字体像素画四遍，字形外角缺一个像素；默认仍是八方向（发光墨囊告示牌）。
// 字形用脚本拼的位图字体。像素级的引擎测试是 T-TXT-OUT-ENG（tests/engine/m2.spec.ts）。
import { describe, expect, it } from 'vitest';
import type { FontPayload } from '../../packages/template-sdk/src/index';
import { outlineOffsets, rasterizeText, resolveStyle, stackGlyphSource, SUB, type ResolvedStyle } from '../../packages/engine/src/text';

/** 字符 c 的墨迹是 (1 + c mod 3) × 7 的实心块（第 0–6 行） */
function font(): FontPayload {
  const data = new Uint8Array(128 * 128 * 4);
  for (let c = 0; c < 256; c++) {
    const cx = (c % 16) * 8;
    const cy = Math.floor(c / 16) * 8;
    for (let y = 0; y < 7; y++) for (let x = 0; x < 1 + (c % 3); x++) data.set([255, 255, 255, 255], ((cy + y) * 128 + cx + x) * 4);
  }
  const rows = Array.from({ length: 16 }, (_, r) => Array.from({ length: 16 }, (_, c) => (r * 16 + c === 0x20 ? 0 : r * 16 + c)));
  return { kind: 'font', providers: [{ type: 'space', advances: [[0x20, 4]] }, { type: 'bitmap', ascent: 7, height: 8, rows, image: { width: 128, height: 128, data } }], skipped: [] };
}
const source = stackGlyphSource(font());
const none = () => undefined;

function px(r: { pixels: Uint8Array; width: number; pad: number }, x: number, y: number): number[] {
  const W = r.width + 2 * r.pad;
  return Array.from(r.pixels.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
}

/** 正文墨迹的包围盒（子像素，含 pad） */
function inkBox(r: { pixels: Uint8Array; width: number; height: number; pad: number }): [number, number, number, number] {
  const W = r.width + 2 * r.pad;
  const H = r.height + 2 * r.pad;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (r.pixels[(y * W + x) * 4 + 3]! > 0) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  return [x0, y0, x1, y1];
}

describe('T-TXT-OUT 描边方向', () => {
  it('T-TXT-OUT-1 不写或写 8 时和原来的样式完全一样（解析结果没有多出的字段，缓存键不变）', () => {
    const base = resolveStyle({ text: 'A', size: 1, outline: '#102030' }).style;
    expect(Object.keys(base)).not.toContain('outlineDirections');
    expect(resolveStyle({ text: 'A', size: 1, outline: '#102030', outlineDirections: 8 }).style).toEqual(base);
    expect(JSON.stringify(resolveStyle({ text: 'A', size: 1, outline: '#102030', outlineDirections: 8 }).style)).toBe(JSON.stringify(base));
    // 没有描边时方向不起作用
    expect(resolveStyle({ text: 'A', size: 1, outlineDirections: 4 }).style).toEqual(resolveStyle({ text: 'A', size: 1 }).style);
    // font 对象给的描边颜色也能配四方向
    expect(resolveStyle({ text: 'A', size: 1, font: { family: 'minecraft:default', outline: '#000000' }, outlineDirections: 4 }).style.outlineDirections).toBe(4);
    expect(outlineOffsets(base)).toHaveLength(8);
  });

  it('T-TXT-OUT-2 四方向：上下左右是描边色，外角缺一个像素；八方向外角也有', () => {
    const plain: ResolvedStyle = { bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline: null };
    const four = { ...plain, outline: '#102030', outlineDirections: 4 as const };
    const eight = { ...plain, outline: '#102030' };
    const main = rasterizeText('AB', source, 0, 'left', none, plain, '#FFFFFF');
    const r4 = rasterizeText('AB', source, 0, 'left', none, four, '#FFFFFF');
    const r8 = rasterizeText('AB', source, 0, 'left', none, eight, '#FFFFFF');
    const [x0, y0, x1, y1] = inkBox(main);
    const outline = [0x10, 0x20, 0x30, 255];
    const clear = [0, 0, 0, 0];
    // 四个外角（各往外 1 个子像素）
    for (const [x, y] of [[x0 - 1, y0 - 1], [x1 + 1, y0 - 1], [x0 - 1, y1 + 1], [x1 + 1, y1 + 1]] as const) {
      expect(px(r4, x, y)).toEqual(clear);
      expect(px(r8, x, y)).toEqual(outline);
    }
    // 上下左右
    for (const [x, y] of [[x0 - 1, y0], [x0, y0 - 1], [x1 + 1, y1], [x1, y1 + 1]] as const) {
      expect(px(r4, x, y)).toEqual(outline);
      expect(px(r8, x, y)).toEqual(outline);
    }
    // 偏移是整 1 个字体像素：左边描边宽 SUB 个子像素，再往外是空的
    expect(px(r4, x0 - SUB, y0)).toEqual(outline);
    expect(px(r4, x0 - SUB - 1, y0)).toEqual(clear);
    // 正文不变；描边只多不少：四方向的描边像素都在八方向里
    const W = main.width + 2 * main.pad;
    for (let i = 0; i < W * (main.height + 2 * main.pad); i++) {
      if (main.pixels[i * 4 + 3]! > 0) expect(px(r4, i % W, Math.floor(i / W))).toEqual(px(main, i % W, Math.floor(i / W)));
      if (r4.pixels[i * 4 + 3]! > 0) expect(r8.pixels[i * 4 + 3]).toBeGreaterThan(0);
    }
  });

  it('T-TXT-OUT-3 方向只能是 4 或 8', () => {
    for (const bad of [0, 2, 6, '4', null]) expect(() => resolveStyle({ text: 'A', size: 1, outline: '#000000', outlineDirections: bad as unknown as 4 })).toThrow(RangeError);
  });

  it('T-TXT-OUT-4 确定性：同样的输入两次逐字节相同', () => {
    const style = resolveStyle({ text: 'AB C', size: 1, outline: '#000000', outlineDirections: 4, bold: true }).style;
    const a = rasterizeText('AB C', source, 0, 'center', none, style, '#80FF20');
    const b = rasterizeText('AB C', source, 0, 'center', none, style, '#80FF20');
    expect(Array.from(a.pixels)).toEqual(Array.from(b.pixels));
  });
});
