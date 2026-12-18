import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { bannerAt, BANNER_SEG, scoreAt } from '../../packages/templates/_lib/src/banner-track';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/pennant-odometer/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, BANNER_SEG);
const score = (n: number) => scoreAt(frame(n), Number(defaults.start), Number(defaults.end));

describe('T-TPL-C237 旗边记数', () => {
  it('T-TPL-C237-1 反向读数单调，旗面文字固定', () => {
    const take = applyPreset(params, presets[2]!, { locale: 'en' });
    const values = Array.from({ length: 89 }, (_, i) => scoreAt(frame(i + 71), 24, 9));
    expect([...new Set(values)]).toEqual(Array.from({ length: 24 - 9 + 1 }, (_, i) => 24 - i));
    expect(take.title).toBe('Harvest');
  });
  it('T-TPL-C237-2 三位数与横杆相互独立，旗面跟随折线展开', () => {
    expect(bannerAt(24)).toMatchObject({ rod: 109, fold: 212 });
    expect(bannerAt(36)).toMatchObject({ rod: 157, fold: 378 });
    expect(bannerAt(160).rod).toBe(207);
    expect(scoreAt(160, 0, 999)).toBe(999);
    expect(bannerAt(160)).toEqual(bannerAt(90));
    expect(bannerAt(228)).toMatchObject({ rod: 161, fold: 295 });
  });
  it('T-TPL-C237-3 双语预设可加载，第二组参数反向计分', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
      expect(takes[1]).toMatchObject({ start: 24, end: 9 });
      expect(takes[2]?.title).toBe(locale === 'en' ? 'Harvest' : '收获');
      expect(takes.slice(0, 2).map((p) => [71, 115, 159].map((f) => scoreAt(frame(f), Number(p.start), Number(p.end))))).toEqual([[0, 50, 100], [24, 17, 9]]);
    }
  });
  it('T-TPL-C237-4 按原片核对跨位、反向拖动、首末帧和改时长', () => {
    expect(win.duration * 60).toBeCloseTo(252);
    const expected = [0, 0, 1, 3, 5, 9, 10, 11, 13, 38, 50, 63, 88, 98, 99, 100, 100];
    expect([70, 71, 72, 74, 75, 79, 80, 81, 82, 104, 115, 126, 148, 157, 158, 159, 160].map(score)).toEqual(expected);
    const changed = overlayWindows(30, 0.6, 3, 0.8);
    for (const f of [159, 80, 71, 115, 80]) {
      expect(score(f - 0.49)).toBe(score(f + 0.49));
      expect(refFrameAt(timeAtRef(f, changed, BANNER_SEG), changed, BANNER_SEG)).toBeCloseTo(f);
    }
    expect([0, 11, 12, 240, 241, 252].map((f) => bannerAt(frame(f)).visible)).toEqual([false, false, true, true, false, false]);
  });
});
