// 084 账号条 allay.builtin.social-handles 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/social-handles.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICON, plainSlot, ROW_PITCH, rowState, rowsLayout, rowWindows, SLOT, within } from '../../packages/templates/social-handles/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/social-handles/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C084 账号条', () => {
  it('T-TPL-C084-1 manifest 合法，默认参数清洗后不变；默认图标都是原版物品的贴图，没有平台的名字和图标', () => {
    expect(manifest.id).toBe('allay.builtin.social-handles');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    for (const i of [1, 2, 3, 4]) expect(d[`row${i}Icon`]).toMatch(/^minecraft:item\//);
    expect(JSON.stringify(manifest)).not.toMatch(/youtube|bilibili|twitch|twitter|discord|tiktok|抖音|油管|哔哩|微博/i);
  });

  it('T-TPL-C084-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toEqual(expect.arrayContaining(['container-panel', 'single-tag', 'two-big', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C084-3 版式：格子 18 × 18、行距 20、图标 16；文字在格子右边空 4 竖直居中；容器面板四周空 7', () => {
    expect([SLOT, ICON, ROW_PITCH]).toEqual([18, 16, 20]);
    const l = rowsLayout(3, 60, 'slot');
    expect(l.slots).toEqual([[0, 0], [0, 20], [0, 40]]);
    expect(l.height).toBe(58);
    expect(l.textX).toBe(22);
    expect(l.textTops[0]).toBe(5);
    expect(l.width).toBe(22 + 60 + 2);
    const p = rowsLayout(2, 60, 'panel');
    expect(p.slots[0]).toEqual([7, 7]);
    expect(p.height).toBe(7 + 20 + 18 + 7);
    expect(rowsLayout(9, 0, 'slot').slots).toHaveLength(4);
    // 没有贴图时的格子：左上深、右下浅、中间灰
    expect(plainSlot().map((r) => r.color)).toEqual(['#FFFFFF', '#373737', '#8B8B8B']);
  });

  it('T-TPL-C084-4 一行行进来：第一行在进入开始时动、最后一行在进入结束时到位；间隔太大时压缩', () => {
    const w = rowWindows(0.1, 0.9, 3, 0.12);
    expect(w[0]![0]).toBeCloseTo(0.1);
    expect(w[2]![1]).toBeCloseTo(0.9);
    expect(w[1]![0] - w[0]![0]).toBeCloseTo(0.12);
    const big = rowWindows(0, 1, 4, 5);
    expect(big[3]![1]).toBeCloseTo(1);
    expect(big[3]![0]).toBeLessThan(1);
    expect(within(0, [0, 1])).toBe(0);
    expect(rowState(0, 0)).toMatchObject({ slot: 0, icon: 0, text: 0 });
    expect(rowState(1, 0)).toEqual({ shift: 0, slot: 1, icon: 1, text: 1 });
    expect(rowState(1, 1)).toMatchObject({ slot: 0, icon: 0, text: 0 });
  });
});
