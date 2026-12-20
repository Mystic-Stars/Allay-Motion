import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, edgeCorrection, pose, RING, CUES } from '../../packages/templates/picture-burst/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/picture-burst/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C314-1 先横向膨胀再白闪，图块沿用原图坐标', () => {
  expect(pose(64, 64, 18).top).toBe(108);
  expect(pose(13, 64, 18).top).toBeCloseTo(354.4);
  for (const [f, w, h] of [[104, 150, 147], [120, 210, 156], [128, 281, 168]] as const) {
    const p = pose(f, 64, 18);
    expect(130 * (1 + p.expansion)).toBeCloseTo(w);
    expect(p.height).toBe(h);
  }
  expect(pose(104, 64, 18)).toMatchObject({ dx: -3, dy: -1 });
  expect(pose(118.5, 64, 18)).toMatchObject({ dx: -0.25, dy: 1.75 });
  expect(pose(127, 64, 18)).toMatchObject({ dx: 5, dy: 5 });
  expect(pose(85, 64, 18).exposure).toBe(1);
  expect(pose(64, 64, 18).dx).toBeCloseTo(-0.85);
  expect(pose(120, 64, 18).smear).toBeCloseTo(10.3);
  expect(pose(129, 64, 18)).toMatchObject({ shrink: 0.742, vertical: 0.88 });
  expect(pose(132, 64, 18).shrink).toBeCloseTo(0.106, 12);
  expect(pose(132, 64, 18).vertical).toBeCloseTo(0.64, 12);
  expect(pose(132.5, 64, 18).shrink).toBe(0);
  expect(pose(133, 64, 18).shrink).toBe(0);
  expect(pose(123, 64, 18).outer).toBe(0);
  expect(pose(124, 64, 18).outer).toBe(31);
});
it('T-TPL-C314-5 方块腰带偏转和白环转动彼此独立，入场先经过快速上升段', () => {
  expect([19, 21, 23, 36, 44].map(f => pose(f, 64, 18).top)).toEqual([306, 272, 233, 140, 123]);
  for (const [f, angle] of [[114, 0.9], [126, 2.1], [128, 4], [132, 11]] as const) {
    expect(pose(f, 64, 18).roll * 180 / Math.PI).toBeCloseTo(angle, 10);
    expect(pose(f, 64, 0).roll).toBe(0);
  }
  expect(pose(128, 64, 18).angle).toBe(0);
  expect(pose(128, 64, 18).roll).not.toBe(pose(128, 64, 18).ringAngle);
  expect(pose(104, 64, 18).boundsX).toBeCloseTo(0.94);
  expect(pose(124, 64, 18).boundsY).toBeCloseTo(1.17);
});

it('T-TPL-C314-2 最低力度仍向外扩张，环孔随后追上', () => {
  expect(pose(128, 20, 0).expansion).toBeGreaterThan(0);
  expect(pose(130, 20, 0).inner).toBe(12);
  expect(pose(139, 20, 0).inner).toBeGreaterThan(pose(139, 20, 0).outer);
  expect(pose(132, 20, 0).inner).toBe(52);
  expect(pose(140, 64, 18).visible).toBe(false);
  expect(RING.x).toBe(-8);
  expect(pose(136, 64, 0).ringAngle).toBe(0);
  expect(pose(136, 64, 18).ringAngle * 180 / Math.PI).toBeCloseTo(9.75);
  expect(pose(132, 64, 18).ringGrid).toEqual([10.296, 10.297, 0.17, -0.07]);
  expect(pose(132.5, 64, 18).ringGrid[0]).toBeCloseTo(10.295, 4);
  expect(pose(139, 64, 18).ringAngle).toBeLessThan(pose(136, 64, 18).ringAngle);
  const counts = Array.from({ length: 16 }, (_, i) => {
    const { inner, outer } = pose(124 + i, 64, 18);
    let cells = 0;
    for (let y = -17; y < 17; y++) for (let x = -17; x < 17; x++) {
      const u = x + 0.5, v = y + 0.5;
      if (Math.hypot(u, v) * RING.step < outer && Math.hypot(u + RING.offset, v + RING.offset) * RING.step > inner) cells++;
    }
    return cells;
  });
  expect(counts).toEqual([32, 80, 80, 112, 156, 208, 252, 284, 296, 292, 276, 276, 219, 187, 187, 96]);
});

it('T-TPL-C314-3 两种语言加载两组预设，参数可保存，默认 163 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"block": "minecraft:tnt"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"grid": 3, "force": 95});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const intervals = (Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60;
    expect(intervals).toBeCloseTo(162, 10);
    expect(Math.ceil(intervals - 1e-6) + 1).toBe(163);
  }
});

it('T-TPL-C314-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [13, 18, 24, 32, 48, 64, 80, 104, 114, 120, 124, 126, 128, 129, 132, 136, 139, 140, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 64, 18);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C314-6 震颤补偿分离方块和白环，变速时首闪和退场不跨拍', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (const f of [13, 68, 121, 124, 126, 139, 140, 162]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  }
  for (const sub of [-0.8, 0, 0.8]) {
    expect(pose(12 + sub, 64, 18, 12).visible).toBe(false);
    expect(pose(13 + sub, 64, 18, 13).visible).toBe(true);
    expect(pose(123 + sub, 64, 18, 123).outer).toBe(0);
    expect(pose(124 + sub, 64, 18, 124).outer).toBe(31);
    expect(pose(139 + sub, 64, 18, 139).outer).toBe(164.48);
    expect(pose(140 + sub, 64, 18, 140).visible).toBe(false);
  }
  expect(edgeCorrection(122)).toEqual([2, 0, -2, 0]);
  expect(edgeCorrection(126)).toEqual([-0.5, 0, -5, -1]);
  expect(edgeCorrection(129)).toEqual([0, 0, 0, 0]);
});
