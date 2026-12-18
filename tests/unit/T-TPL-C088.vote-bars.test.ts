// 088 投票条 allay.builtin.vote-bars 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/vote-bars.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { atlasRegion, BAR_W, digitsOf, filledWidth, flashOn, FLASHES, FLASH_PERIOD, percentText, raceValue, sprite, voteLayout, winner } from '../../packages/templates/vote-bars/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/vote-bars/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C088 投票条', () => {
  it('T-TPL-C088-1 manifest 合法，默认参数清洗后不变', () => {
    expect(manifest.id).toBe('allay.builtin.vote-bars');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect([d.colorA, d.colorB]).toEqual(['blue', 'red']);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  });

  it('T-TPL-C088-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toEqual(expect.arrayContaining(['close-call', 'landslide', 'center-big', 'force-unicode']));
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

  it('T-TPL-C088-3 Boss 栏：182 × 5，两条上边相距 19，名字在栏上 9；精灵名和旧图集 gui/bars 的位置', () => {
    const l = voteLayout();
    expect(l.barTops).toEqual([9, 28]);
    expect(l.nameTops).toEqual([0, 19]);
    expect(l.height).toBe(33);
    expect(sprite('blue', 'progress')).toBe('minecraft:gui/sprites/boss_bar/blue_progress');
    expect(atlasRegion('pink', 'background')).toEqual([0, 0, 182, 5]);
    expect(atlasRegion('blue', 'progress')).toEqual([0, 15, 182, 5]);
    expect(atlasRegion('white', 'progress')).toEqual([0, 65, 182, 5]);
    expect([filledWidth(0), filledWidth(0.001), filledWidth(0.5), filledWidth(1)]).toEqual([0, 1, 91, BAR_W]);
  });

  it('T-TPL-C088-4 比赛：从 0 开始、正好停在各自的百分比，中途会互相超过', () => {
    expect(raceValue(0, 0.62, 1, 0)).toBe(0);
    expect(raceValue(1, 0.62, 1, 0)).toBe(0.62);
    expect(raceValue(1, 0.38, 1, Math.PI)).toBe(0.38);
    const ps = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);
    const lead = ps.map((p) => Math.sign(raceValue(p, 0.62, 1, 0) - raceValue(p, 0.38, 1, Math.PI)));
    expect(lead).toContain(-1);
    expect(lead).toContain(1);
    // race = 0 时一直是 A 领先
    expect(ps.every((p) => raceValue(p, 0.62, 0, 0) >= raceValue(p, 0.38, 0, Math.PI))).toBe(true);
  });

  it('T-TPL-C088-5 百分比的显示、赢家、闪烁', () => {
    expect(percentText(0.625)).toBe('63%');
    expect(digitsOf(0.07)).toEqual([7, null, null]);
    expect(digitsOf(0.62)).toEqual([2, 6, null]);
    expect(digitsOf(1)).toEqual([0, 0, 1]);
    expect(winner(0.6, 0.4)).toBe(0);
    expect(winner(0.4, 0.6)).toBe(1);
    expect(winner(0.5, 0.5)).toBeNull();
    expect(flashOn(2.999, 3)).toBe(false);
    expect(flashOn(3, 3)).toBe(true);
    expect(flashOn(3 + FLASH_PERIOD * 0.75, 3)).toBe(false);
    expect(flashOn(3 + FLASH_PERIOD * FLASHES, 3)).toBe(false);
  });
});
