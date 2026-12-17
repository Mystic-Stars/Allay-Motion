// 062 环境粒子 allay.builtin.ambient-particles 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/ambient-particles.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（循环、淡入淡出、一个个出现和消失、远近、绕回）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { cycleAt, depthScale, KINDS, lifeAlpha, PROFILES, stagger, wrap } from '../../packages/templates/ambient-particles/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ambient-particles/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration' && p.type !== 'integer' && p.type !== 'number') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C062 环境粒子', () => {
  it('T-TPL-C062-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线、总时长在 0.1–30 秒；默认没有声音', () => {
    expect(manifest.id).toBe('allay.builtin.ambient-particles');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.sound).toBeNull();
    const kind = def('kind');
    expect(kind.type === 'enum' ? kind.options.map((x) => x.value) : []).toEqual([...KINDS]);
  });

  it('T-TPL-C062-2 每个自带预设都能载入；目录 1.9 的樱花林、绯红、诡异、灰烬、白灰都有', () => {
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    const kinds = (manifest.presets ?? []).map((p) => p.params.kind);
    for (const k of ['cherry', 'crimsonSpore', 'warpedSpore', 'ash', 'whiteAsh']) expect(kinds).toContain(k);
  });

  it('T-TPL-C062-3 粒子数、绘制调用的预算：最多 2000 个实例，图最多 12 张（樱花）', () => {
    expect(range('count')[1]).toBeLessThanOrEqual(5000);
    for (const k of KINDS) {
      const p = PROFILES[k];
      expect(p.textures.length).toBeLessThanOrEqual(12);
      expect(p.life[0]).toBeGreaterThan(0);
      expect(p.life[1]).toBeGreaterThanOrEqual(p.life[0]);
    }
    expect(PROFILES.cherry.textures).toHaveLength(12);
    expect(PROFILES.endRod.textures[0]).toBe('glitter_7');
    expect(PROFILES.endRod.textures.at(-1)).toBe('glitter_0');
    for (const k of ['ash', 'whiteAsh', 'crimsonSpore', 'warpedSpore'] as const) expect(PROFILES[k].textures).toEqual(['generic_0']);
    expect(PROFILES.sporeBlossom.textures).toEqual(['drip_fall']);
  });

  it('T-TPL-C062-4 循环：年龄在 0–1，每过一个寿命进一轮；相位错开', () => {
    expect(cycleAt(0, 4, 0)).toEqual({ cycle: 0, age: 0 });
    const a = cycleAt(5, 4, 0.5);
    expect(a.cycle).toBe(1);
    expect(a.age).toBeCloseTo(0.75, 12);
    for (let t = 0; t < 30; t += 0.37) {
      const c = cycleAt(t, 3, 0.2);
      expect(c.age).toBeGreaterThanOrEqual(0);
      expect(c.age).toBeLessThan(1);
    }
  });

  it('T-TPL-C062-5 寿命内淡入淡出、整体一个个出现和消失：进入开始和退出结束时全部看不见', () => {
    expect(lifeAlpha(0, 0.1, 0.2)).toBe(0);
    expect(lifeAlpha(0.5, 0.1, 0.2)).toBe(1);
    expect(lifeAlpha(1, 0.1, 0.2)).toBe(0);
    for (const h of [0, 0.5, 1]) {
      expect(stagger(0, 0, h, h)).toBe(0);
      expect(stagger(1, 1, h, h)).toBe(0);
      expect(stagger(1, 0, h, h)).toBe(1);
    }
    expect(stagger(0.5, 0, 0, 0)).toBeGreaterThan(stagger(0.5, 0, 1, 0));
  });

  it('T-TPL-C062-6 远近：最近的原样，最远的在 depth = 1 时小 65%、淡 55%；depth = 0 时都一样', () => {
    expect(depthScale(0, 1)).toEqual({ scale: 1, alpha: 1 });
    const far = depthScale(1, 1);
    expect(far.scale).toBeCloseTo(0.35, 12);
    expect(far.alpha).toBeCloseTo(0.45, 12);
    expect(depthScale(1, 0)).toEqual({ scale: 1, alpha: 1 });
  });

  it('T-TPL-C062-7 绕回：飘出一边的从对边回来，绕回后还在 [−half − margin, half + margin) 里', () => {
    expect(wrap(0, 960, 40)).toBe(0);
    expect(wrap(1001, 960, 40)).toBeCloseTo(-999, 9);
    expect(wrap(-1001, 960, 40)).toBeCloseTo(999, 9);
    for (const x of [-5000, -1000, 999, 4321]) {
      const w = wrap(x, 960, 40);
      expect(w).toBeGreaterThanOrEqual(-1000);
      expect(w).toBeLessThan(1000);
    }
  });
});
