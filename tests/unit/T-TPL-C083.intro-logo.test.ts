// 083 片头标志 allay.builtin.intro-logo 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/intro-logo.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { breakAt, breakState, contentLayout, CRACK_STAGES, holeDepth, refillAt, refillIn, revealOrder, toRevealShape, vanish, wallIn } from '../../packages/templates/intro-logo/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/intro-logo/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C083 片头标志', () => {
  it('T-TPL-C083-1 manifest 合法，默认参数清洗后不变；属于频道包装组；默认没有标志图片', () => {
    expect(manifest.id).toBe('allay.builtin.intro-logo');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.logo).toBe('');
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  });

  it('T-TPL-C083-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['obsidian-square', 'wool-rainbow', 'force-unicode']));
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

  it('T-TPL-C083-3 洞的形状：圆按距离、方按切比雪夫距离、外接框按内容的半宽半高；挨着洞边的格子算在里面', () => {
    expect(toRevealShape('x')).toBe('circle');
    expect(holeDepth('circle', 300, 400, 500, 0, 0, 0)).toBeCloseTo(1);
    expect(holeDepth('square', 490, -490, 500, 0, 0, 0)).toBeCloseTo(0.98);
    expect(holeDepth('circle', 490, 490, 500, 0, 0, 0)).toBeGreaterThan(1);
    expect(holeDepth('logoBox', 200, 100, 0, 200, 100, 0)).toBeCloseTo(1);
    // 半格的放宽
    expect(holeDepth('circle', 530, 0, 500, 0, 0, 80)).toBeLessThan(1);
    const o = revealOrder([0.1, 0.5, 0.9], [0, 0, 0]);
    expect(o).toEqual([0, 0.5, 1]);
  });

  it('T-TPL-C083-4 内容：标志在上、名字和标语在下，整块竖直居中；没有标志时只有文字', () => {
    const c = contentLayout(1080, 2, 0.36, 300, 70, 400, 40);
    expect(c.logo.w).toBeCloseTo(388.8);
    expect(c.logo.h).toBeCloseTo(194.4);
    expect(c.logo.y).toBeGreaterThan(c.nameY);
    expect(c.nameY).toBeGreaterThan(c.taglineY);
    // 竖直居中：上沿和下沿对称
    expect(c.logo.y + c.logo.h / 2).toBeCloseTo(-(c.taglineY - 20));
    expect(c.hx).toBeCloseTo(400 / 2 + 54);
    const t = contentLayout(1080, null, 0.36, 500, 140, 0, 0);
    expect(t.logo.w).toBe(0);
    expect(t.nameY).toBeCloseTo(0);
  });

  it('T-TPL-C083-5 分段：墙先冒齐，再挖开（裂纹 0–9 后缩没），填回去时外圈先，最后整面墙掉没', () => {
    expect(wallIn(0, 0)).toBe(0);
    expect(wallIn(0.28, 1)).toBe(1);
    expect(breakState(0.2, 0)).toEqual({ scale: 1, crack: -1 });
    expect(breakState(1, 1).scale).toBe(0);
    expect(breakState(1, 0).scale).toBe(0);
    // 中间那格在挖开窗口里先出裂纹
    const mid = breakState(0.35, 0);
    expect(mid.scale).toBe(1);
    expect(mid.crack).toBeGreaterThanOrEqual(0);
    expect(mid.crack).toBeLessThan(CRACK_STAGES);
    expect(breakAt(1)).toBeCloseTo(1);
    expect(refillIn(0, 0.5)).toBe(0);
    expect(refillIn(0.42, 0)).toBe(1);
    expect(refillAt(1)).toBeLessThan(refillAt(0));
    expect(vanish(0, 0.5)).toEqual({ drop: 0, scale: 1 });
    expect(vanish(1, 0.99).scale).toBe(0);
  });
});
