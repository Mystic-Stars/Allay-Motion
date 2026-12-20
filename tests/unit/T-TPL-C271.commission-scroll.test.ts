import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, textDrift } from '../../packages/templates/commission-scroll/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/commission-scroll/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C271-1 右侧先展开，左侧随后跟上', () => {
  expect(pose(28).left).toBeLessThan(0);
  expect(pose(23).right).toBeLessThan(0);
  expect(pose(24).right).toBeGreaterThan(0);
  expect(pose(28).right).toBe(10);
  expect([pose(24).front, pose(24).tip]).toEqual([427, 448]);
  expect([pose(36).front, pose(36).tip]).toEqual([241, 465]);
  expect(pose(22).visible).toBe(true);
  expect(pose(21).visible).toBe(false);
  expect(pose(341).visible).toBe(true);
  expect(pose(342).visible).toBe(false);
  expect(Array.from({ length: 21 }, (_, i) => pose(i + 24).front)).toEqual([
    427, 420, 401, 399, 382, 374, 353, 344, 321, 299, 292, 267, 241, 222, 208, 188, 176, 176, 175, 175, 175,
  ]);
  expect(pose(32.25).front).toBeCloseTo(317.5625);
  expect(pose(32.5).front).toBe(310);
  expect(pose(32)).toMatchObject({ corner: 318, rollX: 440, bottom: 29 });
  expect(pose(40)).toMatchObject({ front: 176, tip: 461, bottom: 69 });
  expect(pose(105).front).toBe(174);
  expect(pose(156).bottom).toBe(130);
  expect(pose(70).curl).toBe(37);
  expect(pose(80).curl).toBe(13);
  expect(pose(100).curl).toBe(0);
  expect(pose(44).peel).toBe(0);
  expect(pose(45).peel).toBeGreaterThan(0);
  expect(pose(48).center).toBe(69);
  expect(pose(60).center).toBe(102);
  expect(pose(150).center).toBe(118);
  expect(pose(43).peel).toBe(0);
  expect(pose(52).peel).toBe(1);
  expect(pose(52).lower).toBe(0);
  expect(pose(60).lower).toBeCloseTo(0.55);
  expect(pose(48).right - pose(48).left).toBe(67);
  expect(pose(160).left).toBe(pose(160).right);
});
it('T-TPL-C271-5 纸背尖端、左折片、右端斜切和含影外框分别取样', () => {
  expect(pose(24)).toMatchObject({ corner: 420, front: 427 });
  expect(pose(39)).toMatchObject({ corner: 178, front: 188, seamX: 450 });
  expect(pose(40)).toMatchObject({ capX: 186, capY: 1.25, seamX: 452, reverseWidth: 16.4 });
  expect(pose(44)).toMatchObject({ capX: 206, reverseWidth: 6 });
  expect(pose(45)).toMatchObject({ top: 6, capY: 10.3, reverseWidth: 4 });
  expect(pose(46)).toMatchObject({ top: 11, capY: 11.3 });
  expect(pose(48).reverseWidth).toBe(0);
  expect(textDrift(156)).toEqual([0, -0.65, 0.62, -0.79]);
  expect(textDrift(220).slice(0, 3)).toEqual([1, 0.85, 1.5]);
  expect(textDrift(220)[3]).toBeCloseTo(0.16, 12);
});

it('T-TPL-C271-2 收纸时左边先抬高，末尾两边都在画外', () => {
  expect(pose(315).squeeze).toBeCloseTo(0.37);
  expect(pose(326).squeeze).toBe(1);
  expect(pose(316).left).toBeLessThan(pose(316).right);
  expect(pose(341).right).toBe(4);
  expect(pose(342).right).toBeLessThan(0);
  expect(pose(345).right).toBeLessThan(0);
  expect(CUES).toEqual([39, 337]);
});

it('T-TPL-C271-3 两种语言加载两组预设，参数可保存，默认 353 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"paper": "#D4B291"});
    expect(a).toMatchObject({"title": "NEW OBJECTIVE", "description": "Description goes here"});
    expect(b).toMatchObject({"paper": "#EDE7DC", "ink": "#343649"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    for (const preset of [a!, b!]) {
      const timing = overlayWindows(60, Number(preset.inDuration), Number(preset.hold), Number(preset.outDuration));
      expect(timing.duration * 60).toBeCloseTo(352, 9);
      expect(frameCount(timing.duration, 60)).toBe(353);
      for (const f of [1, SEG.inEnd, SEG.outStart, ...CUES, 351]) {
        expect(refFrameAt(f / 60, timing, SEG)).toBeCloseTo(f, 9);
      }
    }
  }
});

it('T-TPL-C271-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [27, 36, 43, 48, 52, 60, 78, 150, 290, 316, 330, 337, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C271-6 文字在展开与收回时分别左移，纸背先离场，顶行残影仅多留一帧', () => {
  expect([55, 72, 150, 325, 72].map(n => pose(n).titleOffset)).toEqual([-1, -1, 0, -2, -1]);
  expect(pose(341)).toMatchObject({ visible: true, contact: 0 });
  expect(pose(342)).toMatchObject({ visible: false, contact: .16 });
  for (let f = 343; f <= 352; f++) expect(pose(f)).toMatchObject({ visible: false, contact: 0 });
});
