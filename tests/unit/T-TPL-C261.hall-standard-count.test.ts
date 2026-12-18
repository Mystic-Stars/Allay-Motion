import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { bannerAt, BANNER_SEG, scoreAt } from '../../packages/templates/_lib/src/banner-track';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/hall-standard-count/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, BANNER_SEG);
const score = (n: number) => scoreAt(frame(n), Number(defaults.start), Number(defaults.end));

describe('T-TPL-C261 领地旗计分', () => {
  it('T-TPL-C261-1 反向读数单调，旗面文字固定', () => {
    const take = applyPreset(params, presets[2]!, { locale: 'en' });
    const values = Array.from({ length: 89 }, (_, i) => scoreAt(frame(i + 71), 18, 4));
    expect([...new Set(values)]).toEqual(Array.from({ length: 18 - 4 + 1 }, (_, i) => 18 - i));
    expect(take.realm).toBe('Stone bay');
  });
  it('T-TPL-C261-2 三位数与横杆相互独立，旗面跟随折线展开', () => {
    expect(bannerAt(24)).toMatchObject({ rod: 109, fold: 212 });
    expect(bannerAt(36)).toMatchObject({ rod: 157, fold: 378 });
    expect(bannerAt(160).rod).toBe(207);
    expect(scoreAt(160, 0, 999)).toBe(999);
    expect(bannerAt(160)).toEqual(bannerAt(90));
    expect(bannerAt(228)).toMatchObject({ rod: 161, fold: 295 });
  });
  it('T-TPL-C261-3 双语预设可加载，第二组参数反向计分', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
      expect(takes[1]).toMatchObject({ start: 18, end: 4 });
      expect(takes[2]?.realm).toBe(locale === 'en' ? 'Stone bay' : '石湾');
      expect(takes.slice(0, 2).map((p) => [71, 115, 159].map((f) => scoreAt(frame(f), Number(p.start), Number(p.end))))).toEqual([[100, 50, 0], [18, 11, 4]]);
    }
  });
  it('T-TPL-C261-4 按原片核对跨位、反向拖动、首末帧和改时长', () => {
    expect(win.duration * 60).toBeCloseTo(252);
    // 原片第 70–159 帧，按十帧一行核读。
    const expected = [
      100, 100, 99, 98, 97, 95, 94, 93, 92, 91,
      90, 89, 88, 86, 85, 84, 83, 82, 81, 80,
      78, 77, 76, 75, 74, 73, 72, 70, 69, 68,
      67, 66, 65, 64, 62, 61, 60, 59, 58, 57,
      56, 55, 53, 52, 51, 50, 49, 48, 47, 45,
      44, 43, 42, 41, 40, 39, 37, 36, 35, 34,
      33, 32, 31, 30, 28, 27, 26, 25, 24, 23,
      22, 20, 19, 18, 17, 16, 15, 14, 12, 11,
      10, 9, 8, 7, 6, 5, 3, 2, 1, 0,
    ];
    expect(Array.from({ length: 90 }, (_, i) => score(i + 70))).toEqual(expected);
    const changed = overlayWindows(30, 0.6, 3, 0.8);
    for (const f of [159, 80, 71, 115, 80]) {
      expect(score(f - 0.49)).toBe(score(f + 0.49));
      expect(refFrameAt(timeAtRef(f, changed, BANNER_SEG), changed, BANNER_SEG)).toBeCloseTo(f);
    }
    expect([0, 11, 12, 240, 241, 252].map((f) => bannerAt(frame(f)).visible)).toEqual([false, false, true, true, false, false]);
  });
});
