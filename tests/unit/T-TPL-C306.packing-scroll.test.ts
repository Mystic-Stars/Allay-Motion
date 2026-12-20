import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES } from '../../packages/templates/packing-scroll/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/packing-scroll/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C306-1 三物同卷，展开前窄轴遮住两侧', () => {
  expect(pose(34).halfW).toBe(44);
  expect(pose(56).halfW).toBe(173);
  expect(manifest.params!.filter(p => p.type === 'item')).toHaveLength(3);
});
it('T-TPL-C306-2 收纸完成才落出，标题随纸面摇摆', () => {
  expect(pose(224).halfW).toBe(30);
  expect(pose(252).y).toBe(337);
  expect(pose(258).visible).toBe(false);
  expect(CUES).toEqual([15, 58, 213, 255]);
});

it('T-TPL-C306-3 两种语言加载两组预设，参数可保存，默认 271 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"item2": "minecraft:flow_banner_pattern", "item3": "minecraft:paper"});
    expect(a).toMatchObject({"title": "Main Text"});
    expect(b).toMatchObject({"item1": "minecraft:emerald", "item2": "minecraft:diamond", "item3": "minecraft:amethyst_shard"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(270, 9);
    expect(frameCount(duration, 60)).toBe(271);
    expect(SEG.outEnd).toBe(269);
  }
});

it('T-TPL-C306-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [9, 18, 37, 48, 52, 58, 80, 122, 196, 209, 213, 219, 240, 252, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C306-5 两轴逐帧加速，读帧右低左高，合卷后改变倾角再落下', () => {
  for (const [f, w] of [[34, 94.2], [50,192], [51,215], [52,243], [53,275],
    [54,306], [55,328], [208,267], [209,232], [210,194], [211,161], [212,138]] as const) {
    expect(pose(f).outside * 2).toBeCloseTo(w, 5);
  }
  expect(pose(120)).toMatchObject({ x: 322, y: 186.5, lean: .018 });
  expect(pose(130).lean).toBeGreaterThan(pose(120).lean);
  expect(pose(224).lean).toBeCloseTo(-.029);
  expect([3,4,257,258].map(f => pose(f).visible)).toEqual([false,true,true,false]);
});
