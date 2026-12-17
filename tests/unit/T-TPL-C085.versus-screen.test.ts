// 085 对决 allay.builtin.versus-screen 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/versus-screen.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flash, headDistance, panelQuads, shake, skinUv, versusLayout, vsScale, FACE, HAT } from '../../packages/templates/versus-screen/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/versus-screen/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C085 对决', () => {
  it('T-TPL-C085-1 manifest 合法，默认参数清洗后不变；默认皮肤是史蒂夫和爱丽克斯（游戏文件里的默认皮肤）', () => {
    expect(manifest.id).toBe('allay.builtin.versus-screen');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.skinA).toBe('minecraft:entity/player/wide/steve');
    expect(d.skinB).toBe('minecraft:entity/player/wide/alex');
    expect(d.impactSound).toBe('minecraft:block.anvil.land');
  });

  it('T-TPL-C085-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toEqual(expect.arrayContaining(['explosion', 'overlay', 'team-match', 'force-unicode']));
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

  it('T-TPL-C085-3 头像取皮肤 (8, 8) 的脸和 (40, 8) 的帽子层；三种画幅头像都在画面里、不重叠', () => {
    expect(skinUv(FACE, 64, 64)).toEqual([0.125, 0.125, 0.25, 0.25]);
    expect(skinUv(HAT, 64, 32)).toEqual([0.625, 0.25, 0.75, 0.5]);
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const l = versusLayout(w, h);
      const s = l.head * (9 / 8);
      for (const [x, y] of [l.a, l.b]) {
        expect(Math.abs(x) + s / 2).toBeLessThanOrEqual(w / 2);
        expect(Math.abs(y) + s / 2).toBeLessThanOrEqual(h / 2);
      }
      const gap = l.orientation === 'row' ? l.b[0] - l.a[0] : l.a[1] - l.b[1];
      expect(gap).toBeGreaterThan(s);
      expect(l.orientation).toBe(w >= h ? 'row' : 'column');
    }
  });

  it('T-TPL-C085-4 背景：没进来时整块在画面外，进来后两块拼满画面（抖动时也不露边）', () => {
    const [w, h] = [1920, 1080];
    const l = versusLayout(w, h);
    const out = panelQuads(w, h, l, 0, 0);
    expect(Math.max(out.a[0]!, out.a[2]!, out.a[4]!, out.a[6]!)).toBeLessThan(-w / 2);
    expect(Math.min(out.b[0]!, out.b[2]!, out.b[4]!, out.b[6]!)).toBeGreaterThan(w / 2);
    const full = panelQuads(w, h, l, 1, 1);
    // A 的右边就是 B 的左边
    expect([full.a[6], full.a[4]]).toEqual([full.b[0], full.b[2]]);
    expect(full.a[1]!).toBeGreaterThan(h / 2 + 20);
    expect(Math.min(full.a[0]!, full.a[2]!)).toBeLessThan(-w / 2);
  });

  it('T-TPL-C085-5 撞上：头像越来越快、在撞上时到位，被弹回一点再回原位；VS 之后砸下；白闪、抖动只在撞上后', () => {
    expect(headDistance(0.2, 0.2, 0.9, 1000, 300)).toBe(1000);
    expect(headDistance(0.9, 0.2, 0.9, 1000, 300)).toBe(0);
    // 前一半走得比后一半少（加速）
    expect(1000 - headDistance(0.55, 0.2, 0.9, 1000, 300)).toBeLessThan(500);
    expect(headDistance(1.05, 0.2, 0.9, 1000, 300)).toBeGreaterThan(0);
    expect(headDistance(1.3, 0.2, 0.9, 1000, 300)).toBe(0);
    expect(vsScale(0.9, 0.9)).toBe(0);
    expect(vsScale(0.9 + 0.08 + 0.001, 0.9)).toBeCloseTo(3, 1);
    expect(vsScale(3, 0.9)).toBe(1);
    expect(flash(0.89, 0.9)).toBe(0);
    expect(flash(0.9, 0.9)).toBeCloseTo(0.7);
    expect(shake(0.9, 0.9, 20)).toEqual([0, 0]);
    expect(shake(2, 0.9, 20)).toEqual([0, 0]);
  });
});
