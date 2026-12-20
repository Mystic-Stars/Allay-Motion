import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, SIZE, CUES, SEAM } from '../../packages/templates/tile-picture-break/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/tile-picture-break/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C297-1 切缝两边共用 284×160 图窗，断裂前没有间隙', () => {
  expect(SIZE).toEqual([284, 160]);
  expect(SEAM[0][0]).toBe(0);
  expect(SEAM.at(-1)?.[0]).toBe(1);
  expect(SEAM[2]).toEqual([0.31, -22]);
  expect(pose(62, 33).gap).toBe(0);
  expect(pose(64, 33).gap).toBe(7);
  expect(CUES).toEqual([18, 64]);
});
it('T-TPL-C297-2 失色和外移分开计算，不整体淡出', () => {
  expect(pose(70, 33).gray).toBe(1);
  expect(pose(92, 50).gap).toBeGreaterThan(pose(92, 33).gap);
  expect(pose(110, 33).visible).toBe(true);
});

it('T-TPL-C297-3 两种语言加载两组预设，参数可保存，默认 113 个间隔并含透明尾帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"cols": 3, "rows": 2, "spread": 50});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(113);
  }
});

it('T-TPL-C297-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [1, 8, 24, 48, 62, 63, 64, 66, 70, 75, 82, 92, 105, 110, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 33);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C297-5 末帧残片保留完整快门，新增透明帧不改变两片的坠落速度', () => {
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
  expect(frameCount(win.duration, 60)).toBe(114);
  for (const [f, y] of [[82,123],[98,194],[108,291],[110,318],[111,336],[112,357]] as const) {
    const p = pose(refFrameAt(f / 60, win, SEG), 33);
    expect(p.y).toBeCloseTo(y);
    expect(p.visible).toBe(true);
  }
  expect(pose(112.49, 33).visible).toBe(true);
  expect(pose(112.51, 33).visible).toBe(false);
  expect(pose(.49, 33).visible).toBe(false);
  expect(pose(82, 33).shake).toBe(15);
});
