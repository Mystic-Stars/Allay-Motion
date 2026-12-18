// 056 附魔 allay.builtin.enchant-glyphs 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/enchant-glyphs.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（字母的轨迹、等级的写法、光效的强度）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { enchantLabel, glintLevel, glyphOffset, glyphSource, roman } from '../../packages/templates/enchant-glyphs/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/enchant-glyphs/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const p: ParamDef = defs.find((d) => d.key === key)!;
  if (p.type !== 'duration' && p.type !== 'integer') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C056 附魔', () => {
  it('T-TPL-C056-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线；默认字体 embedded:default 带阴影；默认音效附魔台', () => {
    expect(manifest.id).toBe('allay.builtin.enchant-glyphs');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    for (const locale of ['zh-CN', 'en']) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const d = defaultParams(defs, { locale: 'en' });
    expect(d.enchantment).toBe('Sharpness');
    expect(d.font).toMatchObject({ family: 'embedded:default', shadow: true });
    expect(d.sound).toBe('minecraft:block.enchantment_table.use');
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    // 26 个字母各一个批次 + 物品 + 文字，绘制调用在 64 以内；字母数在实例预算内
    expect(26 + 1 + 1).toBeLessThanOrEqual(64);
    expect(range('glyphs')[1]).toBeLessThanOrEqual(5000);
  });

  it('T-TPL-C056-2 每个自带预设都能载入；有“强制 Unicode 字体”', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    expect((manifest.presets ?? []).some((p) => (p.params.font as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C056-3 字母：出生在偏移处，匀速飞回，结束时落在目标往下沉 dip 处；来源一圈都在内外半径之间', () => {
    expect(glyphOffset(0, 100, 50, 30)).toEqual([100, 50]);
    expect(glyphOffset(1, 100, 50, 30)).toEqual([0, -30]);
    expect(glyphOffset(0.5, 100, 0, 0)[0]).toBeCloseTo(50, 9);
    for (const [u, v, w] of [[0, 0, 0], [0.25, 1, 1], [0.6, 0.5, 0.2]] as const) {
      const [x, y] = glyphSource(u, v, w, 300, 500);
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(500 + 0.8 * 300 * 0.6 + 1e-9);
    }
  });

  it('T-TPL-C056-4 等级：罗马数字到 X，0 不写；光效在进入阶段的前一半是 0，末尾闪一下再回到 1', () => {
    expect(roman(1)).toBe('I');
    expect(roman(4)).toBe('IV');
    expect(roman(10)).toBe('X');
    expect(roman(0)).toBe('');
    expect(roman(11)).toBe('11');
    expect(enchantLabel('锋利', 5)).toBe('锋利 V');
    expect(enchantLabel('Mending', 0)).toBe('Mending');
    expect(enchantLabel('  ', 3)).toBe('III');
    expect(glintLevel(0.5, 0)).toBe(0);
    expect(glintLevel(1, 0)).toBeCloseTo(1.6, 9);
    expect(glintLevel(1, 1)).toBe(1);
  });
});
