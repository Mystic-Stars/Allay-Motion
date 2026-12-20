import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, ARROW, CUES, wipeBounds, LETTERS, noteAt, prefixOpacity, reflectionPose } from '../../packages/templates/margin-slide/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/margin-slide/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C265-1 实体和图像使用相同的推进节奏', () => {
  expect(pose(15).k).toBeCloseTo(0.803);
  expect(pose(15)).toEqual(pose(17));
  expect(pose(80).k).toBe(1);
  expect(LETTERS).toEqual([18, 13, 8, 10, 3, 5]);
  expect(prefixOpacity(pose(4).tick)).toEqual([0, 0.735, 0]);
  expect(prefixOpacity(pose(9).tick)).toEqual([0, 1, 0.64]);
  expect(prefixOpacity(pose(13).tick)).toEqual([0.62, 1, 1]);
  expect(prefixOpacity(pose(18).tick)).toEqual([1, 1, 1]);
  expect(pose(5).headingScale).toBeCloseTo(0.834);
  expect(pose(20).headingScale).toBeGreaterThan(pose(20).k);
  expect(pose(78).headingScale).toBe(1);
  expect(pose(155).headingScale).toBeCloseTo(0.884);
});
it('T-TPL-C265-2 箭头停稳后斜向擦除，最后透明', () => {
  expect(ARROW.settle).toBeLessThan(SEG.inEnd);
  expect(pose(152).wipe).toBeLessThan(0);
  expect(pose(153).wipe).toBe(17);
  expect(pose(155).wipe).toBe(46);
  expect(pose(158).wipe).toBe(110);
  expect(pose(159.75).wipe).toBe(296);
  expect(pose(161).wipe).toBeGreaterThan(280);
  expect(wipeBounds(26, 3)).toEqual([133, 640]);
  expect(wipeBounds(182, 1)).toEqual([283, 409]);
  expect(wipeBounds(360, 3)).toEqual([0, 524]);
  expect(pose(162).visible).toBe(true);
  expect(pose(163).visible).toBe(false);
  expect(pose(0).visible).toBe(false);
});

it('T-TPL-C265-3 两种语言加载两组预设，参数可保存，163 帧后追加透明尾帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"guardian": "minecraft:warden", "label": "WARDEN", "prefix": "THE", "note": "DEADLIEST", "detail": "MOB!"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"inset": 42, "page": 7});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(163);
  }
});

it('T-TPL-C265-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [1, 4, 9, 14, 20, 32, 44, 78, 130, 148, 152, 154, 157, 160, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C265-5 侧标每五帧更新，两行按各自的字心和基线弹入', () => {
  expect(noteAt(19, 0)[2]).toBe(0);
  expect(noteAt(20, 0)[2]).toBe(12);
  expect(noteAt(20, 2)[2]).toBe(0);
  expect(noteAt(34, 9)[2]).toBe(0);
  expect(noteAt(35, 9)[2]).toBe(4);
  expect(noteAt(40, 12)[2]).toBe(0);
  expect(noteAt(45, 12)[2]).toBe(8);
  expect(noteAt(75, 1)).toEqual(noteAt(79.2, 1));
  expect(noteAt(75, 1).slice(0, 3)).toEqual([-49, 1, 21]);
  expect(noteAt(80, 1)[2]).toBe(20);
  expect(noteAt(150, 12)).toEqual(noteAt(154, 12));
});

it('T-TPL-C265-6 镜面以脚底为轴，白角保持三帧，透明首尾不漏子帧', () => {
  expect(reflectionPose(pose(78).k, 20)).toEqual({ floor: 153.5, size: 1, reflectedHeight: -.76 });
  expect(reflectionPose(1, 42).floor).toBeLessThan(reflectionPose(1, 20).floor);
  expect(reflectionPose(2, 20).floor).toBe(307);
  for (const f of [160,161,162,162.24]) {
    expect(pose(f)).toMatchObject({ tick: 160, wipe: 296, visible: true });
  }
  expect([.24,.76,162.76,163].map(f => pose(f).visible)).toEqual([false,true,false,false]);
});
