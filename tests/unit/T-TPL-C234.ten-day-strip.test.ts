import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { calendarScale, dayCell, DAYS, stampScale } from '../../packages/templates/_lib/src/calendar-track';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ten-day-strip/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;

describe('T-TPL-C234 十日打卡', () => {
  it('T-TPL-C234-1 截至当天，后面的格子只有编号', () => {
    for (const day of [1, 6, 10]) {
      expect(DAYS.map((_, i) => stampScale(100, i, day))).toEqual(Array.from({ length: 10 }, (_, i) => Number(i < day)));
    }
  });
  it('T-TPL-C234-2 画幅只影响整体缩放，十格固定为两排五列', () => {
    const cells = DAYS.map((_, i) => dayCell(i));
    expect(cells).toHaveLength(10);
    expect(cells.map((cell) => cell.y)).toEqual([275, 275, 275, 275, 275, 446, 446, 446, 446, 446]);
    expect(cells.slice(0, 5).map((cell) => cell.x)).toEqual([-346, -173, 0, 173, 346]);
    expect(cells.slice(5).map((cell) => cell.x)).toEqual([-346, -173, 0, 173, 346]);
  });
  it('T-TPL-C234-3 十日收官和第六日预设双语参数有效', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'tenth-day', 'sixth-day']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      expect(takes.map((p) => p.day)).toEqual([10, 10, 6]);
      expect(takes[0]?.label).not.toBe(takes[1]?.label);
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
    }
  });
  it('T-TPL-C234-4 逐格检查前后帧、回跳和最后一格的放大', () => {
    [43, 47, 51, 55, 59, 63, 68, 73, 79, 85].forEach((f, i) => {
      const state = (n: number) => stampScale(n, i, 10);
      expect([f - 1, f, f + 1, 100, f - 1, f].map(state)).toEqual(i === 9 ? [0, 0.72, 0.93, 1, 0, 0.72] : [0, 1, 1, 1, 0, 1]);
    });
    expect(calendarScale(162)).toBeGreaterThan(0);
    expect(calendarScale(163)).toBe(0);
  });
});
