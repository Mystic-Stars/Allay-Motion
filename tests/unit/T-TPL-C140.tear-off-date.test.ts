import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { calendarScale, calendarSegments, FRONT, pagePose, stampScale } from '../../packages/templates/_lib/src/calendar-track';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/tear-off-date/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;

describe('T-TPL-C140 撕页大日历', () => {
  it('T-TPL-C140-1 跨月用旧页 31 和新页 1，不补中间日期', () => {
    expect(applyPreset(params, presets[1]!, { locale: 'en' })).toMatchObject({ mode: 'date', oldDay: 31, newDay: 1 });
    expect(pagePose(18, FRONT - 1).visible).toBe(true);
    expect(pagePose(18, FRONT).visible).toBe(false);
    expect(pagePose(43, FRONT - 1).visible).toBe(false);
    expect(pagePose(43, FRONT).visible).toBe(true);
  });
  it('T-TPL-C140-2 七张纸逐层遮挡，最后一页落定前回弹', () => {
    expect(Array.from({ length: FRONT + 1 }, (_, i) => pagePose(22, i).height)).toEqual([588, 534, 405, 300, 219, 78, 15]);
    expect(pagePose(31, FRONT).height).toBeLessThan(pagePose(31, FRONT - 1).height);
    expect(pagePose(44, FRONT).height).toBeGreaterThan(pagePose(54, FRONT).height);
    expect(pagePose(76, FRONT).height).toBe(594);
  });
  it('T-TPL-C140-3 标准演示是逐格活动表，双语预设均可读取', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'new-month']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const standard = applyPreset(params, presets[0]!, { locale });
      expect(standard).toMatchObject({ mode: 'events', oldDay: 14, newDay: 15, slot1: 'minecraft:chest', slot10: 'minecraft:end_portal_frame' });
      for (const p of presets) {
        const take = applyPreset(params, p, { locale });
        expect(sanitizeParams(params, take)).toEqual(take);
      }
    }
  });
  it('T-TPL-C140-4 跳回触发帧仍然落格，拉长停留段不改变入场', () => {
    for (const hold of [1.41667, 4]) {
      const win = overlayWindows(60, 0.73333, hold, 0.85);
      const seg = calendarSegments(true);
      const stamp = (f: number) => stampScale(refFrameAt(timeAtRef(f, win, seg), win, seg), 0, 10);
      expect([42, 43, 44, 90, 42, 43].map(stamp)).toEqual([0, 1, 1, 1, 0, 1]);
      expect(timeAtRef(43, win, seg) * 60).toBeCloseTo(44, 2);
    }
    expect([128, 154, 163].map(calendarScale)).toEqual([1, 0.71, 0]);
  });
});
