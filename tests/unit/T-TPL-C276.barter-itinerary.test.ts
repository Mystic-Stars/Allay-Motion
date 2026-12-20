import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, CUES, iconCenters, iconVisibility, pose } from '../../packages/templates/barter-itinerary/src/layout';
import { arrowhead, tip } from '../../packages/templates/barter-itinerary/src/ribbon';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/barter-itinerary/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C276 连续换物路', () => {
  it('T-TPL-C276-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    const p = defaultParams(defs);
    expect(p).toMatchObject({ first: 'minecraft:emerald', last: 'minecraft:totem_of_undying', line: '#FFFFFF' });
    for (const key of ['middle', 'cost1', 'cost2']) expect(p).not.toHaveProperty(key);
    expect(manifest.presets![1]!.params).toEqual({ first: p.last, last: p.first });
  });
  it('T-TPL-C276-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    expect(win.duration * 60).toBeCloseTo(324, 9);
    expect(1 + Math.round(win.duration * 60)).toBe(325);
    expect(SEG.inStart).toBe(1);
    expect(SEG.outEnd).toBe(323);
    for (const event of [...CUES, 35, 64, 89, 91, 257, 262, 276, 296].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('T-TPL-C276-5 第 0–4、302–324 帧保持空白，图腾在 89–276 帧可见', () => {
    expect(defaultParams(defs).roseTotem).toBe(true);
    const win = overlayWindows(60, 2, 137 / 60, 67 / 60);
    for (let i = 324; i >= 0; i--) {
      const f = refFrameAt(i / 60, win, SEG);
      expect(f).toBeCloseTo(i, 8);
      expect(iconVisibility(f)).toEqual({ first: i >= 5 && i <= 301, last: i >= 89 && i <= 276 });
    }
    expect(iconCenters(160, true, true).end).toBe(275);
    expect(iconCenters(160, false, false).end).toBe(279);
    expect(iconCenters(89, true, true).end).toBe(408);
    expect(iconCenters(5, true, true).start).toBeCloseTo(-38.8);
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('T-TPL-C276-1 白线沿弧长连续绘出，箭头独立长大', () => {
    expect(CUES).toEqual([10, 96, 287]);
    expect(pose(34).line).toBe(0);
    for (let f = 35; f <= 96; f++) expect(pose(f).line).toBeGreaterThan(pose(f - 1).line);
    expect(pose(64).line).toBe(.5);
    expect(pose(90).arrow).toBe(0);
    expect(pose(91).arrow).toBeGreaterThan(0);
    expect(pose(110).arrow).toBe(1);
    for (const [f, x, y] of [[43,243,120],[54,356,141],[68,253,176],[90,382,258],[96,364,262]] as const) {
      const point = tip(pose(f).line);
      expect(Math.abs(point.x - x)).toBeLessThan(1);
      expect(Math.abs(point.y - y)).toBeLessThan(1);
    }
  });
  it('第 160 帧笔宽随路径变化，圆头与箭头背面相交', () => {
    const widths = Array.from({ length: 1001 }, (_, i) => tip(i / 1000).width);
    expect(Math.min(...widths)).toBeCloseTo(3.47, 1);
    expect(Math.max(...widths)).toBeCloseTo(5.35, 1);
    const [point, top, bottom] = arrowhead;
    expect(point[0]).toBe(354);
    expect(top[1]).toBeLessThan(253);
    expect(bottom[1]).toBeGreaterThan(271);
    const end = tip(1);
    const back = top[0] + (bottom[0] - top[0]) * (end.y - top[1]) / (bottom[1] - top[1]);
    expect(Math.abs(end.x - back)).toBeLessThan(end.width / 2);
  });
  it('T-TPL-C276-2 逆序定位时回线和两件物品各自退场', () => {
    for (let f = 297; f > 255; f--) expect(pose(f).line).toBeLessThan(pose(f - 1).line);
    expect(pose(297).opacity).toBe(0);
    expect(pose(301).start).toBe(402.5);
    expect(pose(280).line).toBe(.262);
    expect(pose(277).end).toBeGreaterThan(415);
    expect(pose(276).end).toBe(400);
    expect(pose(270)).toMatchObject({ start: 109.5, end: 319, dy: 21, line: .59 });
    expect(pose(262).arrow).toBe(0);
    expect(pose(261).arrow).toBeGreaterThan(0);
    expect(pose(96).end).toBe(340);
    expect(pose(89).end).toBe(412);
    expect(pose(5).start).toBe(-42);
  });
});
