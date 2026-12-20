import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { captionBox, SEG, pose, projectionAt, CUES } from '../../packages/templates/archive-evidence/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/archive-evidence/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C243-1 桌先到，纸从上方独立落入，图窗默认留空', () => {
  expect(pose(40).lower).toBe(237);
  expect(pose(40).bottom).toBeLessThan(0);
  expect(pose(60).bottom).toBe(124);
  // 纸页向右上倾斜，中心仍在画外时左下角先露出。
  expect(pose(43).bottom - 200 * pose(43).bottomSlope).toBeLessThan(1);
  expect(pose(44).bottom - 200 * pose(44).bottomSlope).toBeGreaterThan(8);
  expect(pose(48).bottomSlope).toBeCloseTo(-0.0337, 4);
  expect(pose(8).lowerSlope).toBeCloseTo(6 / 630, 3);
  expect(pose(80).lowerSlope).toBeCloseTo(43 / 630, 3);
  expect(pose(322).upperSlope).toBeCloseTo(11 / 630, 3);
  expect(manifest.params!.find(p => p.key === 'image')?.default).toBe('');
});
it('T-TPL-C243-2 纸面缓慢放大，退场时纸比桌面先离开', () => {
  expect(pose(190).width).toBeGreaterThan(pose(110).width);
  expect(pose(190).top).toBeCloseTo(53.31);
  const page = pose(147);
  expect(320 + page.farX - page.width / 2).toBeCloseTo(110.69);
  expect(320 + page.nearX + page.width * (1 + page.expansion) / 2).toBeCloseTo(571.44);
  expect(page.bottomSlope).toBeCloseTo(0.0128, 4);
  expect(pose(310).slope).toBeCloseTo(0, 4);
  expect(pose(310).bottomSlope).toBeLessThan(0);
  const [, v, , h, ky, kx, , shear] = projectionAt(147);
  const seam = (x: number, row: number) => {
    const z = h! * (row - v!);
    return 180 + (z * (1 + kx! * x) - shear! * x) / (1 - z * ky!);
  };
  expect(Math.abs(seam(-314.5, 7) - 134)).toBeLessThan(1);
  expect(Math.abs(seam(313.5, 7) - 172)).toBeLessThan(1);
  expect(projectionAt(147.5)).toHaveLength(8);
  expect(projectionAt(323)).toEqual(projectionAt(322));
  expect(pose(322).top).toBeGreaterThan(360);
  expect(pose(322).upper).toBeLessThan(360);
  expect(CUES).toEqual([22, 50, 311]);
});

it('T-TPL-C243-3 两种语言加载两组预设，参数可保存，默认 327 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"paper": "#D3BC93"});
    expect(a).toMatchObject({"caption": "Custom sample text goes here."});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"paper": "#D1CFC7", "blank": "#424750"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(327);
  }
});

it('T-TPL-C243-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [10, 40, 48, 56, 70, 82, 115, 147, 195, 245, 288, 310, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C243-5 纸先离场，桌沿补齐窄条后第 327 帧全空', () => {
  const d = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const w = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(w.duration * 60) + 1).toBe(328);
  expect(timeAtRef(326, w, SEG) * 60).toBeCloseTo(326, 8);
  expect(pose(140).lower - 316 * pose(140).lowerSlope).toBeCloseTo(357.932);
  expect(pose(320).top).toBeLessThan(360);
  expect(pose(321).top).toBeGreaterThan(360);
  expect([280, 298, 322, 324, 326].map(i => pose(i).upper)).toEqual([4, 71, 277, 304.5, 332.5]);
  expect(captionBox(0)[2]).toBe(0);
  expect(captionBox(300)).toEqual([.0625, .845, .6972, .053]);
  expect(captionBox(500)[2]).toBe(.86);
});
