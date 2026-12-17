// 087 角标 allay.builtin.corner-badge 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/corner-badge.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { badgeLayout, badgeState, bobLift, BOB, CORNERS, spinAngle } from '../../packages/templates/corner-badge/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/corner-badge/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const items = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/items.json'), 'utf8')) as Record<string, unknown>;

describe('T-TPL-C087 角标', () => {
  it('T-TPL-C087-1 manifest 合法，默认参数清洗后不变；默认和预设里的物品都在物品目录里', () => {
    expect(manifest.id).toBe('allay.builtin.corner-badge');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const ids = [d.item, ...(manifest.presets ?? []).map((p) => p.params.item).filter((v) => v !== undefined)];
    for (const id of ids) expect(items[id as string], String(id)).toBeDefined();
  });

  it('T-TPL-C087-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['series-mark', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C087-3 掉落物：每秒转 1 弧度，浮动 3.14 秒一个来回、在 0 到 0.4 个边长之间', () => {
    expect(spinAngle(1, 1, 0)).toBeCloseTo(1);
    expect(spinAngle(2 * Math.PI, 1, 0)).toBeCloseTo(2 * Math.PI);
    expect(spinAngle(3, 0, 0.5)).toBe(0);
    expect(bobLift(0, 1, 0)).toBeCloseTo(BOB);
    expect(bobLift(Math.PI / 4, 1, 0)).toBeCloseTo(2 * BOB);
    expect(bobLift((3 * Math.PI) / 4, 1, 0)).toBeCloseTo(0);
    expect(bobLift(Math.PI, 1, 0)).toBeCloseTo(bobLift(0, 1, 0));
    expect(bobLift(1, 0, 0)).toBe(0);
  });

  it('T-TPL-C087-4 版式：四个角、三种画幅，浮到最高时也不出画；文字在朝画面中间那一边', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      for (const corner of CORNERS) {
        const S = 200;
        const l = badgeLayout(w, h, corner, S, 50, 2);
        expect(l.x - S / 2).toBeGreaterThanOrEqual(-w / 2);
        expect(l.x + S / 2).toBeLessThanOrEqual(w / 2);
        expect(l.y - S / 2).toBeGreaterThanOrEqual(-h / 2);
        expect(l.y + S / 2 + 2 * 2 * BOB * S).toBeLessThanOrEqual(h / 2 + 1e-9);
        if (l.align === 'left') expect(l.labelX).toBeGreaterThan(l.x);
        else expect(l.labelX).toBeLessThan(l.x);
      }
    }
  });

  it('T-TPL-C087-5 分段：进入前、退出后什么都没有；停留时到位；物品先于文字', () => {
    expect(badgeState(0, 0)).toEqual({ scale: 0, text: 0, textShift: 0.3 });
    expect(badgeState(1, 0)).toEqual({ scale: 1, text: 1, textShift: 0 });
    const gone = badgeState(1, 1);
    expect([gone.scale, gone.text]).toEqual([0, 0]);
    const early = badgeState(0.3, 0);
    expect(early.scale).toBeGreaterThan(0);
    expect(early.text).toBe(0);
  });
});
