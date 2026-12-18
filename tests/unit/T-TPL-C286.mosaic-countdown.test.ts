import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { beatAt, dotAt, finishAt, pixel, SEG } from '../../packages/templates/mosaic-countdown/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/mosaic-countdown/manifest.json'), 'utf8')));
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

describe('T-TPL-C286 点阵倒计时', () => {
  it('T-TPL-C286-1 三到二的交集常亮，差集逐渐变化', () => {
    let common = 0;
    for (let y = 0; y < 9; y++) for (let x = 0; x < 15; x++) {
      if (!pixel(3, x, y) || !pixel(2, x, y)) continue;
      common++;
      for (const f of [72, 74, 78, 80, 81]) expect(dotAt(beatAt(f, 3, true), x, y)).toBe(1);
    }
    expect(common).toBeGreaterThan(20);
    expect(dotAt(beatAt(76.5, 3, true), 4, 5)).toBe(0.5);
  });
  it('T-TPL-C286-2 各拍数均包含一，终点仅一次转零', () => {
    for (const start of [1, 3, 5, 10]) {
      const values = Array.from({ length: 250 }, (_, i) => beatAt(i, start, true).value);
      expect([...new Set(values)]).toEqual(Array.from({ length: start + 1 }, (_, i) => start - i));
      expect(values.indexOf(0)).toBe(235);
    }
  });
  it('T-TPL-C286-3 三拍开场切换为点阵倒数', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ descending: true, start: 3, dotSize: 12 });
    expect([40, 115, 195, 235].map((f) => beatAt(frame(f), Number(p.start), true).value)).toEqual([3, 2, 1, 0]);
  });
  it('T-TPL-C286-4 正数换拍前后、结束词上冲、光环和余帧', () => {
    expect([80, 81, 82, 155, 156, 157, 80].map((f) => beatAt(frame(f), 3, false).value)).toEqual([1, 2, 2, 2, 3, 3, 1]);
    expect(finishAt(254).y).toBeLessThan(finishAt(278).y);
    expect(finishAt(298).radius).toBe(43);
    expect([307, 308, 309].map((f) => finishAt(f).inner)).toEqual([300, 352, 378]);
    expect([302, 305, 310, 320, 327].map((f) => finishAt(f).angle)).toEqual([-22, -3, 12, 26, 31]);
    expect([320, 324, 327].map((f) => finishAt(f).core)).toEqual([69, 34, 7]);
    expect(finishAt(327).fade).toBeGreaterThan(0);
    expect(finishAt(328).fade).toBe(0);
  });
  it('T-TPL-C286 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(369);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});
