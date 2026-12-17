import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { barAt, crossings, xpAt, SEG } from '../../packages/templates/experience-threshold/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/experience-threshold/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (f: number) => refFrameAt(f / 60, win, SEG);
function takes() {
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const preset of presets) {
      const result = applyPreset(params, preset, { locale });
      expect(sanitizeParams(params, result)).toEqual(result);
    }
  }
  return presets.map((p) => applyPreset(params, p, { locale: 'en' }));
}

describe('T-TPL-C268 经验越级条', () => {
  const xp = { level: 4, carry: 80, gain: 50, unit: 100 };
  it('T-TPL-C268-1 默认经验进一级，末余三十', () => {
    expect(defaults).toMatchObject(xp);
    expect(xpAt(49, xp)).toEqual({ level: 4, remainder: 80 });
    expect(xpAt(175, xp)).toEqual({ level: 5, remainder: 30 });
    expect(barAt(175).progress).toBe(1);
    expect(barAt(55).edge).toBe(313);
    expect(barAt(236).scale).toBeCloseTo(150 / 352);
  });
  it('T-TPL-C268-2 余量归一，多次越级可倒拖', () => {
    const many = { ...xp, unit: 10, carry: 99, gain: 350 };
    expect(crossings(many)).toHaveLength(35);
    expect([175, 49, 175].map((f) => xpAt(f, many))).toEqual([{ level: 48, remainder: 9 }, { level: 13, remainder: 9 }, { level: 48, remainder: 9 }]);
    expect(crossings({ ...xp, gain: 0 })).toEqual([]);
  });
  it('T-TPL-C268-3 跨三级的预设与单次填满区分', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ levels: true, carry: 0, gain: 320, unit: 100 });
    const multi = { ...xp, carry: Number(p.carry), gain: Number(p.gain) };
    expect([105, 175].map((f) => xpAt(frame(f), multi))).toEqual([{ level: 5, remainder: 87 }, { level: 7, remainder: 20 }]);
    expect(crossings(multi)).toHaveLength(3);
  });
  it('T-TPL-C268-4 门槛前后、回跳和声音使用同一时刻', () => {
    const [at] = crossings(xp);
    expect(xpAt(at!, xp)).toEqual({ level: 5, remainder: 0 });
    expect([0, -1, 1, -1, 0].map((i) => xpAt(frame(Math.ceil(at!) + i), xp).level)).toEqual([5, 4, 5, 4, 5]);
  });
  it('T-TPL-C268 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(239);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});
