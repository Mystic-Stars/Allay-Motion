// 100 旗帜 allay.builtin.banner-unfurl 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/banner-unfurl.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BAR_REGION, bannerLayout, bannerState, FACE_REGION, FLAG_H, FLAG_W, gameSwing, PATTERNS, regionUv } from '../../packages/templates/banner-unfurl/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/banner-unfurl/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C100 旗帜', () => {
  it('T-TPL-C100-1 manifest 合法，默认参数清洗后不变；图案选项和代码里的列表一致、不含 mojang', () => {
    expect(manifest.id).toBe('allay.builtin.banner-unfurl');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    for (let i = 1; i <= 4; i++) {
      const p = defs.find((x) => x.key === `pattern${i}`);
      if (p?.type !== 'enum') throw new Error(`pattern${i}`);
      expect(p.options.map((o) => o.value)).toEqual(['none', ...PATTERNS]);
      expect(p.options.some((o) => o.value === 'mojang')).toBe(false);
    }
  });

  it('T-TPL-C100-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['creeper', 'force-unicode']));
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

  it('T-TPL-C100-3 贴图区域：旗面 (1, 1) 起 20 × 40，横杆正面 (2, 44) 起 20 × 2（64 × 64 的图）', () => {
    expect(FACE_REGION).toEqual([1, 1, FLAG_W, FLAG_H]);
    expect(regionUv(FACE_REGION)).toEqual([1 / 64, 1 / 64, 21 / 64, 41 / 64]);
    expect(regionUv(BAR_REGION)).toEqual([2 / 64, 44 / 64, 22 / 64, 46 / 64]);
  });

  it('T-TPL-C100-4 版式：三种画幅都放得下；靠左靠右不出画', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      for (const pos of ['left', 'center', 'right'] as const) {
        const l = bannerLayout(w, h, 0.85, pos, true);
        const halfW = (FLAG_W * l.px) / 2;
        expect(l.cx - halfW).toBeGreaterThanOrEqual(-w / 2);
        expect(l.cx + halfW).toBeLessThanOrEqual(w / 2);
        expect(l.top + 2 * l.px).toBeLessThanOrEqual(h / 2);
        expect(l.textY - (9 * l.textSize) / 2).toBeGreaterThanOrEqual(-h / 2);
      }
    }
    // 默认大小：旗面占画面高度的 60%
    expect(bannerLayout(1920, 1080, 0.6, 'center', true).px * FLAG_H).toBeCloseTo(648);
  });

  it('T-TPL-C100-5 分段：进入前、退出后什么都没有；停留时全展开；游戏的摆角 5 秒一个来回', () => {
    expect(bannerState(0, 0)).toEqual({ bar: 0, cloth: 0, text: 0, textRise: -2 });
    expect(bannerState(1, 0)).toEqual({ bar: 1, cloth: 1, text: 1, textRise: 0 });
    const gone = bannerState(1, 1);
    expect([gone.bar, gone.cloth, gone.text]).toEqual([0, 0, 0]);
    // 先有横杆，再垂旗面，最后文字
    const early = bannerState(0.2, 0);
    expect(early.bar).toBeGreaterThan(early.cloth);
    expect(early.text).toBe(0);
    expect(gameSwing(0)).toBeCloseTo(-0.0025 * Math.PI);
    expect(gameSwing(2.5)).toBeCloseTo(-0.0225 * Math.PI);
    expect(gameSwing(5)).toBeCloseTo(gameSwing(0));
  });
});
