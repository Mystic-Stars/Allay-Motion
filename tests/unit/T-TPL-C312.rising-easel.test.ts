import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES } from '../../packages/templates/rising-easel/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rising-easel/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C312-1 抬起时底边在画外，回落至中心', () => {
  expect(pose(1, 72).y + 130).toBeGreaterThan(360);
  expect(pose(12, 72).y).toBeLessThan(pose(24, 72).y);
  expect(pose(60, 72).y).toBe(182);
});
it('T-TPL-C312-2 退场由位移完成，至第 185 帧仍可见', () => {
  expect(pose(185, 72).visible).toBe(true);
  expect(pose(185, 72).y).toBeGreaterThan(440);
  expect(pose(187, 72).visible).toBe(false);
});

it('T-TPL-C312-3 两种语言加载两组预设，参数可保存，默认 188 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"rise": 36, "lip": 15});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const intervals = (Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60;
    expect(intervals).toBeCloseTo(187, 10);
    expect(Math.ceil(intervals - 1e-6) + 1).toBe(188);
  }
});

it('T-TPL-C312-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [1, 3, 6, 9, 12, 16, 24, 32, 60, 165, 176, 180, 184, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 72);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C312-5 以图心配准上冲、回摆和退场，原片 f185 至 f187 已空', () => {
  for (const [f, x, y, angle] of [
    [1, 318.42, 420.56, 1.2512], [4, 317.32, 274.37, 0.4845],
    [12, 318.88, 115.45, -0.3497], [70, 318, 182, 0],
    [170, 318.08, 165.13, -0.0555], [184, 317.33, 416.03, 0.7588],
  ] as const) {
    const p = pose(f, 72);
    expect(p.x).toBeCloseTo(x, 4);
    expect(p.y).toBeCloseTo(y, 4);
    expect(p.angle).toBeCloseTo(angle, 5);
  }
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (const frame of [0, 1, 170, 180, 184, 185, 186, 187]) {
    const f = refFrameAt(frame / 60, win, SEG);
    expect(f).toBeCloseTo(frame);
    for (const time of [f - 0.49, f + 0.49]) {
      const sample = pose(time, 72, f);
      expect(sample.visible && !sample.cleared).toBe(frame > 0 && frame < 185);
    }
  }
});
