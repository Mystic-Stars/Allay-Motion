import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, PRINTS, deskProjection, paperEdges, reveal, printWindow, grainRow, CUES } from '../../packages/templates/desk-photo-sort/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/desk-photo-sort/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C270-1 主图特写退到六图全景，每个图窗独立可换', () => {
  expect(pose(25).k).toBe(2.25);
  expect(pose(25).closeUp).toBe(1);
  expect(pose(112).closeUp).toBe(0);
  expect(reveal(55, PRINTS[3])).toBeCloseTo(0.31);
  expect(pose(190).k).toBe(1);
  expect(manifest.params!.filter(p => p.key.startsWith('image'))).toHaveLength(6);
  expect(PRINTS.map(p => reveal(190, p))).toEqual([1, 1, 1, 1, 1, 1]);
});
it('T-TPL-C270-2 第三张先于第二张展开，退出时桌面完全滑走', () => {
  expect(reveal(42, PRINTS[2])).toBeCloseTo(0.92);
  expect(reveal(52, PRINTS[2])).toBe(1);
  const camera = pose(42);
  const second = paperEdges(1, 42, camera);
  expect((second[0]! - second[2]! / 2 - 222) * camera.k + camera.cx).toBeGreaterThanOrEqual(640);
  const corners = (i: number, f: number) => {
    const p = pose(f);
    const [x, y, w, a, bx, by, bw, b] = paperEdges(i, f, p);
    return [(x! - w! / 2 - 222) * p.k + p.cx, (y! - a! * w! / 2 - 55) * p.k + p.cy,
      (bx! + bw! / 2 - 222) * p.k + p.cx, (by! + b! * bw! / 2 - 55) * p.k + p.cy];
  };
  expect(corners(0, 190)).toEqual([148.5, 24, 301, 87]);
  expect(corners(1, 47)[0]).toBeGreaterThan(640);
  expect(corners(1, 48)[0]).toBeCloseTo(635);
  expect(corners(1, 380)[2]).toBeCloseTo(620.5);
  expect(corners(3, 355)[1]).toBeCloseTo(234.5);
  expect(reveal(25, PRINTS[2])).toBe(0.31);
  expect(reveal(116, PRINTS[5])).toBeGreaterThan(0.36);
  expect(pose(4).alpha).toBeCloseTo(0.214);
  expect(pose(382).edge).toBe(161);
  expect(pose(404).edge).toBe(359);
  expect(pose(10).alpha).toBe(0.5);
  expect(deskProjection(25)[2]).toBeCloseTo(24.74, 1);
  expect(deskProjection(200)[3]).toBeCloseTo(10.28, 1);
  expect(deskProjection(397.5)).toEqual(deskProjection(397));
  expect(deskProjection(191.5)).toHaveLength(8);
  expect(pose(405).edge).toBeGreaterThan(360);
});

it('T-TPL-C270-3 两种语言加载两组预设，参数可保存，默认 420 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"paper": "#D3BC95"});
    expect(a).toMatchObject({"note1": "1: Sample description text goes here.", "note2": "2: Sample description text goes here.", "note3": "3: Sample description text goes here.", "note4": "4: Sample description text goes here.", "note5": "5: Sample description text goes here.", "note6": "6: Sample description text goes here."});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image1: '', image2: '', image3: '', image4: '', image5: '', image6: '' });
    const photos = { image1: 'file:00000000-0000-4000-8000-000000000001', image2: 'file:00000000-0000-4000-8000-000000000002', image3: 'file:00000000-0000-4000-8000-000000000003', image4: 'file:00000000-0000-4000-8000-000000000004', image5: 'file:00000000-0000-4000-8000-000000000005', image6: 'file:00000000-0000-4000-8000-000000000006' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"wood": "minecraft:block/spruce_planks", "blank": "#8B5234"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    for (const preset of [a!, b!]) {
      const timing = overlayWindows(60, Number(preset.inDuration), Number(preset.hold), Number(preset.outDuration));
      expect(timing.duration * 60).toBeCloseTo(419, 9);
      expect(frameCount(timing.duration, 60)).toBe(420);
      for (const f of [1, SEG.inEnd, SEG.outStart, ...CUES, 418]) {
        expect(refFrameAt(f / 60, timing, SEG)).toBeCloseTo(f, 9);
      }
    }
  }
});

it('T-TPL-C270-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [10, 25, 43, 55, 70, 80, 105, 123, 145, 190, 270, 315, 355, 382, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C270-5 图窗分开揭开，图注在短纸条上保持可读，尾段木纹随桌沿下移', () => {
  for (const [start, first] of [[25, 28], [55, 67], [112, 116]] as const) {
    const closed = printWindow(first - 1, start);
    expect(closed.top).toBe(closed.bottom);
    expect(printWindow(first, start).bottom).toBeGreaterThan(printWindow(first, start).top);
    expect(closed.height).toBeGreaterThan(printWindow(190, start).height * 2);
    for (let n = 0; n < 420; n++) {
      const w = printWindow(n, start);
      expect(w.bottom).toBeGreaterThanOrEqual(w.top);
      expect(w.note + w.height).toBeLessThan(1);
    }
  }
  expect(printWindow(70, 55)).toMatchObject({ top: .42, bottom: .645, note: .485 });
  expect(printWindow(125, 112)).toMatchObject({ top: .27, bottom: .685 });
  expect(grainRow(397, pose(397).edge)).toEqual({ anchor: 0, shrink: 1 });
  expect(grainRow(402, pose(402).edge).anchor).toBeCloseTo(50);
  expect(pose(403).edge).toBe(351);
  expect(pose(404).edge).toBe(359);
  expect(pose(405).edge).toBeGreaterThan(360);
});
