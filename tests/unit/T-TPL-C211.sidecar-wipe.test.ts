import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mountPortrait } from './helpers/portrait-stage';
import template from '../../packages/templates/sidecar-wipe/src/index';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, entranceFrame, itemPose, sidecarAt } from '../../packages/templates/sidecar-wipe/src/layout';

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
  it('T-TPL-C211-9 默认画心弹起，逐帧零偏移，剪辑、蓄势和离场都对齐原片', () => {
    const d = defaultParams(defs, { locale: 'en' });
    const win = transitionWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(d).toMatchObject({ edgeStart: false, item: 'minecraft:totem_of_undying', direction: 'left', lead: 38 });
    expect(win.duration * 60).toBeCloseTo(87, 9);
    expect(win.cutTime * 60).toBeCloseTo(65, 9);
    for (let index = 0; index <= 87; ++index) {
      const f = refFrameAt(index / 60, win, SEG);
      expect(f).toBeCloseTo(index, 9);
      if (index > 0 && index <= 83) {
        const p = sidecarAt(f, index, false);
        expect(p.x).toBeCloseTo(itemPose(index).x, 8);
        expect(p.size).toBeCloseTo(itemPose(index).size, 8);
      }
    }
    for (const i of [0, .25, .49]) expect(sidecarAt(i, i, false).size).toBe(0);
    for (const i of [.51, .78, 1, 1.22, 1.49]) expect(sidecarAt(i, i, false).x).toBe(320);
    expect(sidecarAt(1, 1, false).size).toBe(33.5);
    expect(sidecarAt(65, 65, false)).toMatchObject({ x: 335.2, wipe: 0 });
    expect(sidecarAt(83, 83, false).x).toBe(850.9);
    expect(sidecarAt(84, 84, false).x).toBeGreaterThan(860);
    for (const f of [8, 37, 69]) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 9);
  });
  it('T-TPL-C211-10 贴边仍可选，只改变弹入，第二帧起回到相同的时间轴', () => {
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, { ...d, edgeStart: true }).edgeStart).toBe(true);
    expect(sidecarAt(1, 1, true)).toMatchObject({ x: 0, size: 4.1875 });
    for (const f of [1.8, 2, 31, 41, 65, 71, 83, 31]) expect(sidecarAt(f, f, true)).toEqual(sidecarAt(f, f, false));
  });
  it('T-TPL-C211-11 急拉段不跳速、不越过相邻锚点，倒序求值相同', () => {
    const delta = 1e-5;
    for (let f = 27; f <= 36; ++f) {
      for (const key of ['x', 'size', 'tilt'] as const) {
        const here = itemPose(f)[key];
        const left = (here - itemPose(f - delta)[key]) / delta;
        const right = (itemPose(f + delta)[key] - here) / delta;
        expect(Math.abs(left - right)).toBeLessThan(.004);
        const next = itemPose(f + 1)[key];
        const sample = (i: number) => itemPose(f + i / 16)[key];
        const values = Array.from({ length: 17 }, (_, i) => sample(i));
        expect(Math.min(...values)).toBe(Math.min(here, next));
        expect(Math.max(...values)).toBe(Math.max(here, next));
        expect(values.toReversed()).toEqual(values.map((_, i) => sample(16 - i)));
      }
    }
  });
  it('T-TPL-C211-12 入口实际使用物品栏正面、画心首帧和第 65 帧剪辑点', async () => {
    const { instance, items, root, cues, at } = await mountPortrait(template, 'sidecar-wipe');
    try {
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ id: 'minecraft:totem_of_undying', view: 'gui' });
      expect(Math.round(Number(instance.cutTime) * 60)).toBe(65);
      expect(cues.map(t => Math.round(t * 60))).toEqual([8, 37, 69]);
      for (const f of [0, .49, 86.51, 87]) { at(f); expect(root.visible).toBe(false); }
      for (const f of [1, 31, 41, 65, 67, 83, 1]) {
        at(f);
        expect(root.visible).toBe(true);
        expect(root.children[0]!.visible).toBe(false);
        expect(items[0]!.object.position.x).toBeCloseTo(itemPose(f).x - 320, 8);
        expect(items[0]!.object.scale.x).toBeCloseTo(itemPose(f).size, 8);
      }
    } finally { instance.dispose?.(); }
  });
});
