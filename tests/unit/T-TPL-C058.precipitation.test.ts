// 058 雨雪 allay.builtin.precipitation 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/precipitation.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（各层、前沿、水花、雨声的时刻）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { sampleCues } from '../../packages/templates/_lib/src/cues';
import { columnFront, frontY, intensityMix, KINDS, layerProfile, PROFILES, rainCueTimes, SPLASH_CAP, SPLASH_GRAVITY, SPLASH_VY, splashCount, splashHop, windTilt } from '../../packages/templates/precipitation/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/precipitation/manifest.json'), 'utf8')));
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

describe('T-TPL-C058 雨雪', () => {
  it('T-TPL-C058-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线、总时长在 0.1–30 秒；默认是雨和雨声', () => {
    expect(manifest.id).toBe('allay.builtin.precipitation');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.kind).toBe('rain');
    expect(d.sound).toBe('minecraft:weather.rain');
    const kind = def('kind');
    expect(kind.type === 'enum' ? kind.options.map((x) => x.value) : []).toEqual([...KINDS]);
  });

  it('T-TPL-C058-2 每个自带预设都能载入；雪的预设至少一个，且都不带声音（游戏里下雪没有声音）', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    const snow = (manifest.presets ?? []).filter((p) => p.params.kind === 'snow');
    expect(snow.length).toBeGreaterThanOrEqual(1);
    for (const p of snow) expect(p.params.sound).toBeNull();
  });

  it('T-TPL-C058-3 远近各层：最近一层宽 1、不透明；越远越窄越淡；一层时就是最近那层', () => {
    expect(layerProfile(0, 3)).toEqual({ width: 1, alpha: 1, depth: 0 });
    const far = layerProfile(2, 3);
    expect(far.width).toBeCloseTo(0.3025, 9);
    expect(far.alpha).toBeCloseTo(0.4, 9);
    for (let l = 1; l < 4; l++) {
      expect(layerProfile(l, 4).width).toBeLessThan(layerProfile(l - 1, 4).width);
      expect(layerProfile(l, 4).alpha).toBeLessThan(layerProfile(l - 1, 4).alpha);
    }
    expect(layerProfile(0, 1).alpha).toBe(1);
  });

  it('T-TPL-C058-4 前沿和尾巴：阶段开始时都在顶边（画面全空），结束时都过了底边；中间按各列的延迟先后走', () => {
    const H = 1080;
    for (const delay of [0, 0.3, 1]) {
      expect(columnFront(0, delay)).toBe(0);
      expect(columnFront(1, delay)).toBe(1);
      expect(frontY(columnFront(0, delay), H)).toBe(H / 2);
      expect(frontY(columnFront(1, delay), H)).toBeLessThan(-H / 2);
    }
    expect(columnFront(0.4, 0)).toBeGreaterThan(columnFront(0.4, 0.8));
  });

  it('T-TPL-C058-5 风、强度：0 风是竖直的，±1 是 ±30°；强度越大列越多越浓', () => {
    expect(windTilt(0)).toBe(0);
    expect(windTilt(1)).toBeCloseTo(Math.tan(Math.PI / 6), 12);
    expect(windTilt(-1)).toBeCloseTo(-Math.tan(Math.PI / 6), 12);
    expect(intensityMix(1)).toEqual({ density: 1, alpha: 1 });
    expect(intensityMix(0.1).density).toBeLessThan(intensityMix(0.8).density);
  });

  it('T-TPL-C058-6 雨每秒滚 1.9–2.5 遍贴图（游戏里 32 刻 3–4 遍），雪慢得多', () => {
    const rain = PROFILES.rain;
    expect(rain.repeatsPerSecond * rain.speedJitter[0]).toBeCloseTo(3 / 1.6, 9);
    expect(rain.repeatsPerSecond * rain.speedJitter[1]).toBeCloseTo(4 / 1.6, 9);
    expect(PROFILES.snow.repeatsPerSecond * PROFILES.snow.speedJitter[1]).toBeLessThan(rain.repeatsPerSecond);
  });

  it('T-TPL-C058-7 水花：向上 2–6 格 / 秒、重力 24 格 / 秒²，空中 0.17–0.5 秒；总数有上限，强度和水花量为 0 时没有', () => {
    expect(splashHop(SPLASH_VY[0]).airtime).toBeCloseTo(1 / 6, 9);
    expect(splashHop(SPLASH_VY[1]).airtime).toBeCloseTo(0.5, 9);
    expect(splashHop(6, SPLASH_GRAVITY).peak).toBeCloseTo(0.75, 9);
    expect(splashCount(0, 1, 10)).toBe(0);
    expect(splashCount(1, 1, 2)).toBe(240);
    expect(splashCount(2, 1, 30)).toBe(SPLASH_CAP);
    expect(SPLASH_CAP).toBeLessThanOrEqual(5000);
  });

  it('T-TPL-C058-8 雨声：每 0.9 秒一个，在雨停之前；最多 12 个', () => {
    const times = rainCueTimes(0.1, 3, 0.9);
    expect(times.map((t) => Math.round(t * 10) / 10)).toEqual([0.1, 1, 1.9, 2.8]);
    const many = rainCueTimes(0, 20, 0.9);
    expect(many.length).toBeGreaterThan(12);
    expect(sampleCues(many)).toHaveLength(12);
  });
});
