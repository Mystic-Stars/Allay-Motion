import { expect, it } from 'vitest';
import { fakeResolveResource, setFakeVanillaFont } from '../engine/harness/fake-resources';

it('T-TPL-C146-12 测试符文覆盖拉丁字母，默认字体开关和未注册字体仍能单独回退', async () => {
  const font = (id: string) => fakeResolveResource('font', id);
  try {
    setFakeVanillaFont(false);
    expect(await font('minecraft:default')).toBeNull();
    const runes = await font('minecraft:alt');
    if (runes?.kind !== 'font') throw new Error('测试栈缺少符文字体');
    expect(runes.providers[0]).toEqual({ type: 'space', advances: [[32, 4]] });
    const bitmap = runes.providers[1];
    if (bitmap?.type !== 'bitmap') throw new Error('符文字体缺少点阵');
    const { width, height, data } = bitmap.image;
    expect([width, height, data.length]).toEqual([208, 16, 208 * 16 * 4]);
    const letters = bitmap.rows.map(row => String.fromCodePoint(...row));
    expect(letters).toEqual(['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz']);
    const glyph = (i: number, row: number) => Array.from({ length: 64 }, (_, j) => {
      const x = i * 8 + j % 8, y = row * 8 + Math.floor(j / 8);
      return data[(y * width + x) * 4 + 3];
    });
    const upper = Array.from({ length: 26 }, (_, i) => glyph(i, 0));
    expect(new Set(upper.map(p => p.join(','))).size).toBe(26);
    expect(upper.every(p => p.includes(255) && p.includes(0))).toBe(true);
    expect(upper).toEqual(Array.from({ length: 26 }, (_, i) => glyph(i, 1)));
    setFakeVanillaFont(true);
    expect((await font('minecraft:default'))?.kind).toBe('font');
    expect(await font('minecraft:alt')).toEqual(runes);
    expect(await font('test:missing')).toBeNull();
  } finally {
    setFakeVanillaFont(false);
  }
});
