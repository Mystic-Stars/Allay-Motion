// 073 方块拼字 allay.builtin.block-letters 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/block-letters.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blockSize,
  fallbackColor,
  fitBudget,
  hasWideGlyphs,
  inkCount,
  MAX_BLOCKS,
  placePose,
  placeTimes,
  pool,
  scatterPose,
  scatterVelocity,
  SETTLED,
  thicken,
} from '../../packages/templates/block-letters/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/block-letters/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const full = (w: number, h: number) => ({ width: w, height: h, data: new Uint8Array(w * h).fill(1) });

describe('T-TPL-C073 方块拼字', () => {
  it('T-TPL-C073-1 manifest 合法，默认参数清洗后不变', () => {
    expect(manifest.id).toBe('allay.builtin.block-letters');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.placeSound).toBe('minecraft:block.stone.place');
  });

  it('T-TPL-C073-2 每个自带预设都能载入，时长在 0.1–30 秒之间（参数的最大值也不超过）', () => {
    expect(manifest.presets?.some((p) => (p.params.font as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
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
    const max = (k: string) => (defs.find((p) => p.key === k) as { max: number }).max;
    expect(max('inDuration') + max('hold') + max('outDuration')).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C073-3 方块数不超过上限：先减厚度，再合并像素', () => {
    // 16 个中文字（Unifont 16 × 16 半像素点阵）全满的最坏情况
    const worst = full(16 * 16, 16);
    const r = fitBudget(worst, 3);
    expect(inkCount(r.grid) * r.depth).toBeLessThanOrEqual(MAX_BLOCKS);
    expect(r.depth).toBe(1);
    // 放得下时原样
    const ok = fitBudget(full(10, 8), 3);
    expect(ok).toEqual({ grid: full(10, 8), depth: 3, pooled: 1 });
    // 合并：2 × 2 里至少一半有墨
    const g = { width: 2, height: 2, data: Uint8Array.from([1, 1, 0, 0]) };
    expect(pool(g, 2).data[0]).toBe(1);
    expect(pool({ width: 2, height: 2, data: Uint8Array.from([1, 0, 0, 0]) }, 2).data[0]).toBe(0);
  });

  it('T-TPL-C073-4 中日韩字按半像素取墨；方块边长让整块字放得下', () => {
    expect(hasWideGlyphs('开工')).toBe(true);
    expect(hasWideGlyphs('BUILD')).toBe(false);
    const s = blockSize({ width: 1920, height: 1080 }, 30, 8, 0.8);
    expect(s * 30).toBeLessThanOrEqual(1920 * 0.8 + 1e-9);
    expect(s * 8).toBeLessThanOrEqual(1080 * 0.45 + 1e-9);
    expect(blockSize({ width: 1080, height: 1920 }, 30, 8, 0.8) * 30).toBeLessThanOrEqual(1080 * 0.8 + 1e-9);
  });

  it('T-TPL-C073-8 中日韩字的笔画加粗成两格', () => {
    const g = thicken({ width: 2, height: 1, data: Uint8Array.from([1, 0]) });
    expect([g.width, g.height]).toEqual([3, 2]);
    expect(Array.from(g.data)).toEqual([1, 1, 0, 1, 1, 0]);
  });

  it('T-TPL-C073-5 落位和散开：开始前看不见、落位后精确静止，散开结束看不见', () => {
    expect(placePose(0, 1).scale).toBe(0);
    expect(placePose(1, 1)).toEqual(SETTLED);
    expect(placePose(0.5, 1).dy).toBeGreaterThan(0);
    expect(scatterPose(0, 1, 1, 1, 1)).toEqual(SETTLED);
    expect(scatterPose(1, 1, 1, 1, 1).scale).toBe(0);
    expect(scatterPose(0.3, 1, 1, 1, 1).scale).toBe(1);
    // 往外炸：右边的往右飞
    expect(scatterVelocity(5, 0, 0.5, 0.5, 0.5)[0]).toBeGreaterThan(0);
    expect(scatterVelocity(-5, 0, 0.5, 0.5, 0.5)[0]).toBeLessThan(0);
  });

  it('T-TPL-C073-6 落位时间：顺序值 0 的先开始，顺序值 1 的正好在时间窗结束时落定', () => {
    const p = placeTimes([0, 0.5, 1], 0.1, 2.4);
    expect(p.starts[0]).toBe(0.1);
    expect(p.starts[2]! + p.length).toBeCloseTo(2.4, 9);
    expect(p.length).toBeLessThanOrEqual(0.45);
  });

  it('T-TPL-C073-7 没有贴图时的纯色：染料名用染料色', () => {
    expect(fallbackColor('minecraft:red_concrete')).toBe('#A12722');
    expect(fallbackColor('minecraft:light_blue_concrete')).toBe('#3AAFD9');
    expect(fallbackColor('minecraft:gold_block')).toBe('#F5DA2A');
    expect(fallbackColor('minecraft:whatever')).toMatch(/^#[0-9A-F]{6}$/);
  });
});
