// 090 摄像头边框 allay.builtin.facecam-frame 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/facecam-frame.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANCHORS, blockIn, blockLanding, blockOut, cellCenter, frameLayout, PLATE_ALPHA, swing, toAnchor } from '../../packages/templates/facecam-frame/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/facecam-frame/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C090 摄像头边框', () => {
  it('T-TPL-C090-1 manifest 合法，默认参数清洗后不变；属于频道包装组；开口默认 16 × 9，名牌的字不带阴影', () => {
    expect(manifest.id).toBe('allay.builtin.facecam-frame');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect([d.width, d.height]).toEqual([16, 9]);
    expect((d.nameFont as { shadow: boolean }).shadow).toBe(false);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  });

  it('T-TPL-C090-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['stone-top-left', 'vertical-gold', 'force-unicode']));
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

  it('T-TPL-C090-3 版式：框连同名牌在三种画幅、九个位置都不出画；太大时方块缩小', () => {
    expect(PLATE_ALPHA).toBeCloseTo(0.25, 2);
    expect(toAnchor('x')).toBe('bottomRight');
    for (const [W, H] of [[1920, 1080], [1080, 1080], [1080, 1920]] as const) {
      for (const anchor of ANCHORS) {
        for (const [cols, rows, b] of [[16, 9, 30], [40, 40, 120], [3, 3, 8]] as const) {
          const f = frameLayout(W, H, cols, rows, b, 60, anchor, 40);
          expect(f.left, `${anchor} ${W}x${H}`).toBeGreaterThanOrEqual(-W / 2 - 1e-6);
          expect(f.left + f.width).toBeLessThanOrEqual(W / 2 + 1e-6);
          expect(f.top).toBeLessThanOrEqual(H / 2 + 1e-6);
          expect(f.top - f.height - 60).toBeGreaterThanOrEqual(-H / 2 - 1e-6);
          expect(f.width).toBeCloseTo((cols + 2) * f.block);
          expect(f.block).toBeLessThanOrEqual(b);
        }
      }
    }
    const f = frameLayout(1920, 1080, 16, 9, 30, 40, 'bottomRight', 40);
    expect(f.block).toBe(30);
    expect(f.left + f.width).toBeCloseTo(960 - 40);
    expect(f.top - f.height - 40).toBeCloseTo(-540 + 40);
    expect(cellCenter(f, 0, 0)).toEqual([f.left + 15, f.top - 15]);
    expect(f.plateY).toBeCloseTo(f.top - f.height);
  });

  it('T-TPL-C090-4 分段：进入前没有方块，进入完都落定，退出完都拆掉；名牌的晃动会停', () => {
    expect(blockIn(0, 0)).toBe(0);
    expect(blockIn(0.75, 1)).toBe(1);
    expect(blockLanding(1)).toBeCloseTo(0.75);
    expect(blockOut(0, 0.3)).toBe(1);
    expect(blockOut(1, 0)).toBe(0);
    expect(blockOut(1, 1)).toBe(0);
    expect(swing(0, 0.2)).toBe(0);
    expect(Math.abs(swing(0.2, 0.2))).toBeGreaterThan(0.05);
    expect(Math.abs(swing(4, 0.2))).toBeLessThan(0.001);
  });
});
