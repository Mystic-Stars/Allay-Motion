import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, entranceFrame, itemPose } from '../../packages/templates/sidecar-wipe/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/sidecar-wipe/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C211 物件领幕', () => {
  it('T-TPL-C211-5 默认透明，满幕实底开关与颜色可独立设置', () => {
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults).toMatchObject({ solidBackdrop: false, backdropColor: '#B97935' });
    const custom = { ...defaults, solidBackdrop: true, backdropColor: '#12AB34' };
    expect(sanitizeParams(defs, custom)).toEqual(custom);
  });
  it('T-TPL-C211-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'direction': 'right', 'lead': 62});
  });
  it('T-TPL-C211-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C211-1 第零帧曝光从相反边缘起步，第一帧曝光已汇到画心', () => {
    expect(itemPose(0).size).toBe(0);
    for (const side of [1,-1]) {
      for (const f of [1,3,5,7].map(i => i / 32)) {
        expect(side * (itemPose(f).x - 320)).toBe(-side * 320);
        expect(itemPose(f).size).toBeGreaterThan(0);
        expect(itemPose(1 - f).x).toBe(320);
        expect(itemPose(1 + f).x).toBe(320);
      }
    }
  });
  it('T-TPL-C211-7 单采样和短入场的首个可见帧保持贴边，前一帧整段透明', () => {
    const d = refDurations(SEG);
    for (const fps of [24, 30, 60]) for (const duration of [.15, d.inDuration, 6]) {
      const win = transitionWindows(fps, duration, d.hold, d.outDuration);
      const sample = (i: number) => itemPose(entranceFrame(refFrameAt(i / fps, win, SEG), i));
      for (const i of [0, .25, .5, 1 - 1 / 32]) expect(sample(i).size).toBe(0);
      for (const i of [1, 1 + 1 / 32, 1 + 7 / 32]) {
        expect(sample(i).size).toBeGreaterThan(4);
        expect(sample(i).x).toBe(0);
      }
      for (const i of [12, 2, 2 - 7 / 32]) {
        expect(sample(i)).toEqual(itemPose(refFrameAt(i / fps, win, SEG)));
        if (duration === d.inDuration && i < 3) expect(sample(i).x).toBe(320);
      }
    }
  });
  it('T-TPL-C211-8 按中心弹出边缘与末段仍可见的左臂配准', () => {
    expect([1, 2, 3, 4].map(f => itemPose(f).size)).toEqual([33.5, 64.5, 95, 122.1]);
    expect([81, 82, 83].map(f => itemPose(f).x)).toEqual([826.5, 839.2, 850.9]);
    expect(itemPose(83).size).toBe(itemPose(67).size + .5);
  });
  it('T-TPL-C211-6 按肩部与腰带配准，过冲后回落，拉开时逐步倾斜', () => {
    expect(itemPose(10).size).toBeCloseTo(190.3);
    expect(itemPose(22).size).toBeCloseTo(152.6);
    expect(itemPose(31)).toMatchObject({ x: 173.8, size: 267.8, tilt: 2.23 });
    expect(itemPose(37)).toMatchObject({ x: -66, size: 451.4, tilt: 5.49 });
    expect(itemPose(41).x).toBe(-84);
    expect(itemPose(55).x).toBeCloseTo(46.9);
    expect(itemPose(61).x).toBeCloseTo(188.5);
    expect(itemPose(64).x).toBeCloseTo(294.1);
    expect(itemPose(67).x).toBeCloseTo(423.3);
    expect(itemPose(71).x).toBeCloseTo(592.3);
    for (let f = 41; f < 85; f++) expect(itemPose(f + 1).x).toBeGreaterThan(itemPose(f).x);
    expect(itemPose(85).x).toBeGreaterThan(850);
  });
});
