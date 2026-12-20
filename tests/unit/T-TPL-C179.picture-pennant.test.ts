import { frameCount } from '../../packages/engine/src/frames';
import { recipeClock } from '../../packages/templates/_lib/src/recipe-grid';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, crop, pose, CUES } from '../../packages/templates/picture-pennant/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/picture-pennant/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C179-1 竖图和长图按图窗比例居中裁切', () => {
  for (const ratio of [0.2, 1, 8]) {
    const [l, t, r, b] = crop(ratio);
    expect(l + r).toBeCloseTo(1);
    expect(t + b).toBeCloseTo(1);
    expect(ratio * (r - l) / (b - t)).toBeCloseTo(98 / 112);
  }
});

it('T-TPL-C179-2 浮动与光环不同步，静挂时横杆固定', () => {
  expect(pose(34, 1).y).toBeCloseTo(71.75);
  expect(pose(44, 1).y).toBe(57);
  expect(pose(45, 1).y).toBeCloseTo(49.5);
  expect(pose(34, 1).radius).toBe(51.25);
  expect(pose(48, 1)).toMatchObject({ radius: 69, width: 8.5 });
  expect(pose(62, 1)).toMatchObject({ radius: 74.5, width: 3.875, ring: 0.735 });
  expect(pose(196, 1)).toMatchObject({ width: 3.25, ring: 0.617 });
  expect(pose(22, 1).ring).toBe(0);
  for (const f of [23, 67, 112, 156, 201, 245]) {
    expect(pose(f - 1, 1).ring).toBe(0);
    expect(pose(f, 1).ring).toBeGreaterThan(0.6);
  }
  expect(pose(63, 1).ring).toBeCloseTo(0.47);
  expect(pose(120, 1).radius).toBeCloseTo(45);
  expect(pose(58, 1).y).toBeCloseTo(17.5);
  expect(pose(4, 1).frameAlpha).toBeCloseTo(0.072);
  expect(pose(6, 1).frameAlpha).toBeCloseTo(0.126);
  expect(pose(7, 1).frameAlpha).toBeGreaterThan(0.17);
  expect(pose(8, 1)).toMatchObject({ alpha: 0.097, frameAlpha: 0.225, shade: 0.06 });
  expect(pose(13, 1)).toMatchObject({ alpha: 0.5, frameAlpha: 0.82, shade: 0.25 });
  expect(pose(16, 1).frameAlpha).toBe(1);
  expect(pose(265, 1)).toMatchObject({ alpha: 0.225, frameAlpha: 0.225, shade: 0.225 });
  expect(pose(120, 1).ratio).toBeCloseTo(1.882);
  for (const f of [23, 34, 58, 120, 192]) {
    const p = pose(f, 1);
    expect(p.castY + p.castHeight).toBeCloseTo(p.y + 235.7);
  }
  expect(pose(34, 1).y).toBe(pose(80, 1).y);
  expect(pose(34, 1).radius).not.toBe(pose(80, 1).radius);
  expect(pose(34, 0).y).toBe(pose(58, 0).y);
  expect(CUES).toEqual([19, 259]);
  expect(pose(267, 1)).toMatchObject({ alpha: 0.076, frameAlpha: 0.076, shade: 0.076 });
  expect(pose(268, 1)).toMatchObject({ alpha: 0, frameAlpha: 0, shade: 0 });
});

it('T-TPL-C179-3 两种语言加载两组预设，参数可保存，原片 268 帧再补一帧透明', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"sway": 0, "ripple": false});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(268);
  }
});

it('T-TPL-C179-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [8, 13, 19, 24, 34, 48, 62, 76, 120, 196, 259, 265, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 1);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C179-5 杆顶沿固定周期运动，淡出最后一拍不被透明保护窗吞掉', () => {
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const clock = recipeClock({ params, stage: { fps: 60 } } as unknown as SetupContext, SEG);
  expect(frameCount(clock.duration, 60)).toBe(269);
  for (const [f, y] of [[34, 72.02], [44, 57.35], [45, 49.7], [58, 17.7], [120, 69.7]] as const) {
    expect(pose(f, 1).edgeY).toBeCloseTo(y, 2);
    expect(pose(f + 46, 1).edgeY).toBe(pose(f, 1).edgeY);
    expect(pose(f, 0).edgeY).toBe(45);
  }
  for (const f of [267, 1, 266, 267]) {
    const sample = clock.sample(f / 60);
    expect(sample.visible).toBe(true);
    expect(sample.f).toBeCloseTo(f, 9);
    expect(pose(sample.f, 1).frameAlpha).toBeGreaterThan(0);
  }
  for (const f of [0, .49, 267.51, 268]) expect(clock.sample(f / 60).visible).toBe(false);
});
