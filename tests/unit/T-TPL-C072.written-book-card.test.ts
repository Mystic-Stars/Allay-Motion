// 072 书页卡片 allay.builtin.written-book-card 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/written-book-card.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { LINES_PER_PAGE } from '../../packages/templates/_lib/src/item-book';
import { formatAuthor, formatPageLabel, lineReveal, popScale, wrapLines, writtenChars } from '../../packages/templates/written-book-card/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/written-book-card/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const max = (key: string): number => {
  const p = defs.find((d) => d.key === key) as ParamDef & { max: number };
  return p.max;
};

describe('T-TPL-C072 书页卡片', () => {
  it('T-TPL-C072-1 manifest 合法，默认参数清洗后不变；叠加层、分组 items；文字黑色不带阴影；最长 30 秒', () => {
    expect(manifest.id).toBe('allay.builtin.written-book-card');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'en' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.pageLabel).toBe('Page %1$s of %2$s');
    expect(d.textColor).toBe('#000000');
    for (const k of ['textFont', 'labelFont', 'authorFont']) expect((d[k] as { shadow: boolean }).shadow).toBe(false);
    expect(max('inDuration') + max('hold') + max('outDuration')).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C072-2 每个自带预设都能载入，英文值里没有中文', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toContain('force-unicode');
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v).not.toMatch(/[㐀-鿿]/);
        }
      }
    }
  });

  it('T-TPL-C072-3 折行：在空格处断、断处的空格丢掉；没有空格时在超出的字前断；保留换行和空行；最多 14 行', () => {
    const w = () => 6;
    // 一行最多 3 个字（18 ≤ 20）
    expect(wrapLines('ab cd ef', 20, w)).toEqual(['ab', 'cd', 'ef']);
    expect(wrapLines('abcdefg', 20, w)).toEqual(['abc', 'def', 'g']);
    expect(wrapLines('一二三四', 20, w)).toEqual(['一二三', '四']);
    expect(wrapLines('a\n\nb', 20, w)).toEqual(['a', '', 'b']);
    expect(wrapLines('x\n'.repeat(30), 20, w)).toHaveLength(LINES_PER_PAGE);
  });

  it('T-TPL-C072-4 页码和署名按游戏的翻译格式填', () => {
    expect(formatPageLabel('Page %1$s of %2$s', 1, 3)).toBe('Page 1 of 3');
    expect(formatPageLabel('第%1$s页/共%2$s页', 2, 5)).toBe('第2页/共5页');
    expect(formatPageLabel('%s / %s', 1, 2)).toBe('1 / 2');
    expect(formatAuthor('by %1$s', 'Steve')).toBe('by Steve');
    expect(formatAuthor('%1$s 著', '史蒂夫')).toBe('史蒂夫 著');
  });

  it('T-TPL-C072-5 逐字写出：停留开始前 0 个；写不完时自动加快，在停留的 85% 处写完；各行依次露出', () => {
    expect(writtenChars(0.9, 1, 4, 100, 30)).toBe(0);
    expect(writtenChars(2, 1, 4, 100, 30)).toBe(30);
    expect(writtenChars(1 + 0.85 * 4, 1, 4, 1000, 30)).toBe(1000);
    expect(writtenChars(99, 1, 4, 100, 30)).toBe(100);
    expect(lineReveal([3, 0, 4], 5)).toEqual([3, 0, 2]);
    expect(lineReveal([3, 4], 0)).toEqual([0, 0]);
    expect(popScale(1, 0)).toBe(1);
    expect(popScale(0, 0)).toBeCloseTo(0.85, 9);
  });
});
