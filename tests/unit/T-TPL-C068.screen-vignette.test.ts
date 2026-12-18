// 068 视野叠层 allay.builtin.screen-vignette 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/screen-vignette.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（望远镜的视野框、南瓜滑动、结霜、呼吸、水面）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { frostScale, KINDS, pulseFactor, pumpkinOffset, SCOPE_END, SCOPE_START, scopeScale, scopeSide, TEXTURES, waterline } from '../../packages/templates/screen-vignette/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/screen-vignette/manifest.json'), 'utf8')));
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

describe('T-TPL-C068 视野叠层', () => {
  it('T-TPL-C068-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线、总时长在 0.1–30 秒；默认是望远镜和它的两个声音', () => {
    expect(manifest.id).toBe('allay.builtin.screen-vignette');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.kind).toBe('spyglass');
    expect(d.sound).toBe('minecraft:item.spyglass.use');
    expect(d.outSound).toBe('minecraft:item.spyglass.stop_using');
    const kind = def('kind');
    expect(kind.type === 'enum' ? kind.options.map((x) => x.value) : []).toEqual([...KINDS]);
  });

  it('T-TPL-C068-2 每个自带预设都能载入；五种叠层各有一个（目录 1.9）', () => {
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    const kinds = (manifest.presets ?? []).map((p) => p.params.kind);
    for (const k of KINDS) expect(kinds).toContain(k);
  });

  it('T-TPL-C068-3 贴图路径', () => {
    expect(TEXTURES).toEqual({ pumpkin: 'misc/pumpkinblur', powderSnow: 'misc/powder_snow_outline', vignette: 'misc/vignette', spyglass: 'misc/spyglass_scope', underwater: 'misc/underwater' });
  });

  it('T-TPL-C068-4 望远镜：视野框从 0.5 倍起，按每刻靠近一半（连续时间 e^(−10 s)）弹到 1.125 倍；边长按短边算', () => {
    expect(scopeScale(0)).toBe(SCOPE_START);
    expect(scopeScale(0.05)).toBeCloseTo(1.125 - 0.625 * Math.exp(-0.5), 12);
    expect(scopeScale(1)).toBeCloseTo(SCOPE_END, 4);
    // 逐刻：scale = lerp(0.5, scale, 1.125)，10 刻（0.5 秒）后和闭式差不到 0.02
    let s = SCOPE_START;
    for (let k = 0; k < 10; k++) s += (SCOPE_END - s) * 0.5;
    expect(Math.abs(s - scopeScale(0.5))).toBeLessThan(0.02);
    expect(scopeSide(1920, 1080, 1.125)).toBe(1215);
    expect(scopeSide(1080, 1920, 1)).toBe(1080);
    expect(scopeSide(1080, 1080, 0.5)).toBe(540);
  });

  it('T-TPL-C068-5 南瓜头的滑动、结霜的缩放：进入前、退出后都在画面外，停留时原样', () => {
    expect(pumpkinOffset(0, 0, 1080)).toBe(1080);
    expect(pumpkinOffset(1, 0, 1080)).toBe(0);
    expect(pumpkinOffset(1, 1, 1080)).toBe(1080);
    expect(frostScale(1, 0)).toBe(1);
    expect(frostScale(0, 0)).toBeCloseTo(1.35, 12);
    expect(frostScale(1, 1)).toBeCloseTo(1.35, 12);
  });

  it('T-TPL-C068-6 呼吸：t = 0 时是 1，半个周期时最低 1 − pulse，一个周期回到 1；pulse = 0 不动', () => {
    expect(pulseFactor(0, 0.4, 2)).toBe(1);
    expect(pulseFactor(1, 0.4, 2)).toBeCloseTo(0.6, 12);
    expect(pulseFactor(2, 0.4, 2)).toBeCloseTo(1, 12);
    expect(pulseFactor(0.7, 0, 2)).toBe(1);
  });

  it('T-TPL-C068-7 水面：进入前和退出后，起伏的最高点也在底边以下；停留时在顶边以上', () => {
    const H = 1080;
    const wave = 13;
    expect(waterline(0, 0, H, wave) + wave).toBeLessThanOrEqual(-H / 2);
    expect(waterline(1, 1, H, wave) + wave).toBeLessThanOrEqual(-H / 2);
    expect(waterline(1, 0, H, wave) - wave).toBeGreaterThanOrEqual(H / 2);
  });
});
