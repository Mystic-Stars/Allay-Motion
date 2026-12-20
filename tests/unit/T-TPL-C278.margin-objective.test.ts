import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { completed, marginLayout, objectiveAt, SEG } from '../../packages/templates/margin-objective/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/margin-objective/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C278 边栏目标', () => {
  it('T-TPL-C278-1 纯文字预设只启用短线和字，默认保留原片状态牌', () => {
    expect(d.minimal).toBe(false);
    expect(applyPreset(params, presets[2]!, { locale: 'en' }).minimal).toBe(true);
    expect(objectiveAt(120).wipe).toBeGreaterThan(1);
    expect(objectiveAt(163).wipe).toBeLessThan(0);
  });
  it('T-TPL-C278-2 右停靠从左端正常排字，短线置于右端', () => {
    const l = marginLayout(180, 640, false), r = marginLayout(180, 640, true);
    expect(l.rule).toBeLessThan(l.left);
    expect(r.rule).toBeGreaterThan(r.left + 180);
    expect(r.left).toBeCloseTo(r.x - 90);
    expect(l.x).toBeCloseTo(-r.x);
  });
  it('T-TPL-C278-3 右侧细线预设启用极简模式', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ minimal: true, side: 'right', stroke: 1 });
    }
  });
  it('T-TPL-C278-4 第 68 帧换色，第 70 帧声音峰和最大右移，随后向左回弹', () => {
    expect(win.duration * 60).toBeCloseTo(179);
    expect([67, 68, 69, 67].map((f) => completed(refFrameAt(f / 60, win, SEG)))).toEqual([false, true, true, false]);
    expect([70, 80, 90, 100].map((f) => objectiveAt(f).x)).toEqual([35, -10, 5, 0]);
    const alt = overlayWindows(30, 1, 2, 1);
    for (const f of [9, 10, 11, 67, 68, 69, 70, 71, 160, 161, 162, 68]) expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
  });
  it('T-TPL-C278-5 入场底沿、钻石和退场波峰各按实拍帧定位', () => {
    expect(objectiveAt(8).icon).toBe(0);
    expect(objectiveAt(9).icon).toBeGreaterThan(0);
    expect([10, 15, 60, 68].map(f => objectiveAt(f).bottom)).toEqual([44.5, 68, 96, 92]);
    expect(objectiveAt(67).angle).toBeGreaterThan(objectiveAt(70).angle);
    expect(objectiveAt(76).angle).toBeGreaterThan(objectiveAt(73).angle);
    for (const [f, y] of [[155, 92], [157, 83], [159, 61], [161, 22], [162, 10.5]] as const) {
      expect(9 + 83 * Math.min(1, objectiveAt(f).wipe)).toBeCloseTo(y, 5);
    }
    expect(objectiveAt(163).wipe).toBeLessThan(0);
  });
});
