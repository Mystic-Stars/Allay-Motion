import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { labelStart } from '../../packages/templates/_lib/src/count-label';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { opacityAt, SEG, tickAt, TICKS } from '../../packages/templates/plain-tick/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/plain-tick/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const value = (n: number) => tickAt(frame(n), Number(defaults.start), Number(defaults.end));

describe('T-TPL-C313 素面计数', () => {
  it('T-TPL-C313-1 起终值相同，全程读数不跳', () => {
    expect(new Set(Array.from({ length: 148 }, (_, i) => tickAt(frame(i), 99, 99)))).toEqual(new Set([99]));
  });

  it('T-TPL-C313-2 跨 9 到 10 时保持指定边或中点', () => {
    const values = [20, 21].map((f) => tickAt(frame(f), 9, 15));
    expect(values).toEqual([9, 10]);
    for (const v of values) {
      const width = String(v).length * 150;
      expect(labelStart(300, 300 - width, 'left')).toBe(-150);
      expect(labelStart(300, 300 - width, 'center') + width / 2).toBe(0);
      expect(labelStart(300, 300 - width, 'right') + width).toBe(150);
    }
  });

  it('T-TPL-C313-3 双语预设的单位、对齐和倒数', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'descending']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ start: 15, end: 3, align: 'right', unit: locale === 'en' ? 'units' : '个' });
      expect(takes.map((p) => [51, 87].map((f) => tickAt(frame(f), Number(p.start), Number(p.end))))).toEqual([[50, 100], [9, 3]]);
    }
  });

  it('T-TPL-C313-4 原片 55 逐帧读数，跳时和子帧稳定，首尾透明', () => {
    expect(Array.from({ length: 72 }, (_, i) => value(15 + i))).toEqual([
      0, 1, 3, 4, 6, 7, 8, 10, 11, 13, 14, 15, 17, 18, 19, 21, 22, 24, 25, 26, 28, 29, 31, 32,
      33, 35, 36, 38, 39, 40, 42, 43, 44, 46, 47, 49, 50, 51, 53, 54, 56, 57, 58, 60, 61, 63, 64, 65,
      67, 68, 69, 71, 72, 74, 75, 76, 78, 79, 81, 82, 83, 85, 86, 88, 89, 90, 92, 93, 94, 96, 97, 99,
    ]);
    expect([86, 87, 88, 15, 87].map(value)).toEqual([99, 100, 100, 0, 100]);
    const changed = overlayWindows(24, 0.6, 2, 0.5);
    for (const f of TICKS) {
      expect(value(f - 0.49)).toBe(value(f + 0.49));
      expect(tickAt(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG), 0, 100)).toBe(value(f));
    }
    expect(win.duration * 60).toBeCloseTo(147);
    expect([0, 1, 10, 128, 145, 147].map((n) => opacityAt(frame(n)).toFixed(3))).toEqual(['0.000', '0.047', '1.000', '1.000', '0.105', '0.000']);
  });
});
