import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES } from '../../packages/templates/descending-blind/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/descending-blind/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C311-1 落下只在第 12 帧达到入场最大位移', () => {
  const points = Array.from({ length: 49 }, (_, f) => pose(f, 84, 5).y);
  expect(points.indexOf(Math.max(...points))).toBe(12);
  expect(points.lastIndexOf(Math.max(...points))).toBe(12);
});
it('T-TPL-C311-2 关摆幅时横坐标固定，仍从上方出现', () => {
  for (const f of [2, 6, 12, 24, 169, 180]) expect(pose(f, 116, 0)).toMatchObject({ x: 348, angle: 0 });
  expect(pose(1, 116, 0).y).toBeLessThan(0);
});

it('T-TPL-C311-3 两种语言加载两组预设，参数可保存，默认 186 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"drop": 116, "swing": 0});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(186);
  }
});

it('T-TPL-C311-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [2, 4, 6, 8, 12, 16, 24, 32, 60, 165, 176, 180, 184, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 84, 5);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C311-5 图心轨迹与摆角独立于外接框，最末的微弱残影之后留全透明帧', () => {
  for (const [f, x, y, angle] of [
    [1, 322.89, -34.38, 1.2583], [4, 342.51, 104.02, 0.4877],
    [12, 348.06, 242.28, -0.3494], [70, 348, 185, 0],
    [170, 348.24, 166.29, -0.0549], [184, 336.87, 438.19, 0.7626],
  ] as const) {
    const p = pose(f, 84, 5);
    expect(p.x).toBeCloseTo(x, 4);
    expect(p.y).toBeCloseTo(y, 4);
    expect(p.angle).toBeCloseTo(angle, 5);
  }
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(187);
  for (const frame of [0, 1, 184, 185, 186]) {
    const f = refFrameAt(frame / 60, win, SEG);
    expect(f).toBeCloseTo(frame);
    for (const t of [f - 0.49, f + 0.49]) {
      expect(pose(t, 84, 5, f).visible).toBe(frame > 0 && frame < 186);
    }
  }
});
