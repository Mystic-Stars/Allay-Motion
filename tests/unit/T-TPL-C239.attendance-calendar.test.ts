import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { attendanceAt, FRONT, pageAt, STAMPS, SEG } from '../../packages/templates/attendance-calendar/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/attendance-calendar/manifest.json'), 'utf8')));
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

describe('T-TPL-C239 日历点名', () => {
  it('T-TPL-C239-1 日期翻落前仍显示旧人数，零值不消失', () => {
    expect([86, 87, 88].map((f) => attendanceAt(frame(f), 4, 0, 5, true).count)).toEqual([4, 0, 0]);
  });
  it('T-TPL-C239-2 人数相等时保留翻页及日期变化', () => {
    const states = [75, 81, 87].map((f) => attendanceAt(f, 3, 3, 30, true));
    expect(states.map((v) => v.flip)).toEqual([1, 0, 1]);
    expect(states.map((v) => v.date)).toEqual([30, 31, 31]);
    expect(states.map((v) => v.count)).toEqual([3, 3, 3]);
  });
  it('T-TPL-C239-3 人数减少预设在第 87 帧切换', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ before: 8, after: 3, daily: true });
    expect([86, 87, 170].map((f) => attendanceAt(frame(f), Number(p.before), Number(p.after), 5, true).count)).toEqual([8, 3, 3]);
  });
  it('T-TPL-C239-4 先后页高度、六次盖章和原片末段的提前换值', () => {
    expect(STAMPS).toEqual([23, 27, 34, 40, 46, 53]);
    expect(pageAt(15, FRONT).visible).toBe(false);
    expect(pageAt(20, FRONT).height).toBeCloseTo(92 / 212);
    expect(pageAt(186, FRONT).scale).toBe(0);
    expect([20, 21, 22, 30, 90, 168, 169, 170, 171, 182, 170].map((f) => attendanceAt(frame(f), 100, 45, 5, false).count)).toEqual([100, 99, 99, 96, 76, 50, 50, 49, 49, 45, 49]);
  });
  it('T-TPL-C239 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(189);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});
