// 065 浓烟 allay.builtin.smoke-rise 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/smoke-rise.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（出生时刻、上升、风、垫底的边和吹散的阈值）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { backingEdge, dissolveThreshold, edgeAt, puffAlpha, puffBirth, riseSpeed, windShift } from '../../packages/templates/smoke-rise/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/smoke-rise/manifest.json'), 'utf8')));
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

describe('T-TPL-C065 浓烟', () => {
  it('T-TPL-C065-1 manifest 合法，默认参数清洗后不变；转场、分组 particles、三段时间线、总时长在 0.1–30 秒；默认吹散音效是熄火声，升起音效默认不放', () => {
    expect(manifest.id).toBe('allay.builtin.smoke-rise');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.sound).toBe('minecraft:block.fire.extinguish');
    expect(d.riseSound).toBeNull();
    // 粒子数上限：800 个实例，12 张图 12 个批次
    expect(range('density')[1]).toBeLessThanOrEqual(800);
  });

  it('T-TPL-C065-2 每个自带预设都能载入：值经过清洗后不变；有信号烟和带营火噼啪声的', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    const presets = manifest.presets ?? [];
    expect(presets.some((p) => p.params.signal === true)).toBe(true);
    expect(presets.some((p) => p.params.riseSound === 'minecraft:block.campfire.crackle')).toBe(true);
  });

  it('T-TPL-C065-3 出生时刻：都在 [start, start + span] 里，越往后越密（后一半时间里出生的占 3/4）', () => {
    expect(puffBirth(0, 1, 2)).toBe(1);
    expect(puffBirth(1, 1, 2)).toBe(3);
    expect(puffBirth(-1, 1, 2)).toBe(1);
    expect(puffBirth(0.25, 0, 1)).toBeCloseTo(0.5, 12);
    let late = 0;
    const n = 1000;
    for (let i = 0; i < n; i++) if (puffBirth((i + 0.5) / n, 0, 1) >= 0.5) late++;
    expect(late / n).toBeCloseTo(0.75, 2);
  });

  it('T-TPL-C065-4 上升和风：进入阶段里飘过 1.1 个画面高，信号烟快 1.5 倍；风的位移从 0 越吹越快，方向随符号', () => {
    expect(riseSpeed(1080, 1.2, false) * 1.2).toBeCloseTo(1188, 9);
    expect(riseSpeed(1080, 1.2, true) / riseSpeed(1080, 1.2, false)).toBeCloseTo(1.5, 12);
    expect(windShift(0, 1, 1920)).toBe(0);
    expect(windShift(1, 1, 1920)).toBeCloseTo(1920 * 1.3, 9);
    expect(windShift(1, -0.5, 1920)).toBeCloseTo(-1920 * 0.65, 9);
    expect(windShift(0.5, 1, 1920)).toBeCloseTo(windShift(1, 1, 1920) / 4, 9);
    expect(windShift(0.7, 0, 1920)).toBe(0);
    // 不透明度：普通营火 0.9、后半程淡到 0.35；信号烟一直 0.95
    expect(puffAlpha(0.2, false)).toBe(0.9);
    expect(puffAlpha(1, false)).toBeCloseTo(0.35, 12);
    expect(puffAlpha(1, true)).toBe(0.95);
  });

  it('T-TPL-C065-5 垫底：进入进度 0 时上边连同起伏全在画面下面、1 时全在上面（剪辑点前后一帧盖满）；吹散的阈值 0 时一格不散、1 时全散', () => {
    for (const H of [1080, 1920]) {
      const amp = 190;
      const e = backingEdge(H, amp, 20);
      expect(edgeAt(0, e) + amp).toBeLessThan(-H / 2);
      expect(edgeAt(1, e) - amp).toBeGreaterThan(H / 2);
      expect(edgeAt(-0.2, e)).toBe(e.from);
      expect(edgeAt(1.3, e)).toBe(e.to);
    }
    const soft = 0.08;
    // smoothstep(thr − soft, thr + soft, n)：q = 0 时 n ≥ 0 全是 1，q = 1 时 n ≤ 1 全是 0
    expect(dissolveThreshold(0, soft) + soft).toBeLessThanOrEqual(0);
    expect(dissolveThreshold(1, soft) - soft).toBeGreaterThan(1);
    expect(dissolveThreshold(0.5, soft)).toBeCloseTo(0.5, 12);
    for (const [i, h, o] of [[1.2, 0.3, 1.2], [0.3, 0, 0.3], [4, 3, 4]] as const) {
      const w = transitionWindows(60, i, h, o);
      expect(w.in.end).toBeLessThanOrEqual(w.cutTime - 1 / 60 + 1e-9);
      expect(w.out.start).toBeGreaterThanOrEqual(w.cutTime + 1 / 60 - 1e-9);
    }
  });
});
