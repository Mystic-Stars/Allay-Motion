import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES } from '../../packages/templates/blank-survey-sheet/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/blank-survey-sheet/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C284-1 长卷上升、展开，收窄后在右侧重开', () => {
  expect(pose(6).visible).toBe(false);
  expect(pose(7).visible).toBe(true);
  expect(pose(12).y).toBe(313);
  expect(pose(64).lean).toBeCloseTo(-0.0051, 4);
  expect(pose(72).halfW).toBeCloseTo(224.88);
  expect(pose(174).x).toBeCloseTo(314.31);
  expect(pose(199).offset).toBe(0);
  expect(pose(211).offset).toBeCloseTo(0.67);
  expect(pose(225).offset).toBe(1);
  expect(pose(230).halfW).toBeCloseTo(33.18, 1);
  expect(pose(300).x).toBeCloseTo(468.36, 1);
  expect(pose(300).halfW).toBeCloseTo(125.24, 1);
  expect(pose(270).badges).toEqual([0, 0]);
  expect(pose(278).badges).toEqual([1.2, 0]);
  expect(pose(287).badges).toEqual([1, 1.2]);
});
it('T-TPL-C284-2 林地按五帧换形，第二幕从偏左上方逐格挖空', () => {
  expect([182, 183, 187, 188, 208, 212, 213, 233].map(f => pose(f).forest)).toEqual([0, 1, 1, 2, 6, 6, 7, 11]);
  expect([227.49, 227.51, 232.49, 232.51].map(f => pose(f).forest)).toEqual([9, 10, 10, 11]);
  expect(pose(370).hole).toBe(0);
  expect(pose(380).hole).toBe(196.59);
  expect(pose(390).hole).toBe(309.78);
  expect(pose(403).hole).toBe(357.74);
  expect(pose(403).visible).toBe(true);
  expect(pose(404).visible).toBe(false);
  expect(CUES).toContain(213);
});

it('T-TPL-C284-3 两种语言加载两组预设，参数可保存，默认 429 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({ titleFont: { family: 'minecraft:default', bold: true } });
    const normal = { ...a, titleFont: { family: 'minecraft:default', bold: false } };
    expect(sanitizeParams(manifest.params!, normal, { locale }).titleFont).toMatchObject({ bold: false });
    expect(a).toMatchObject({"paper": "#D3BC93"});
    expect(a).toMatchObject({"title": "Main Text", "line1": "- This is a", "line2": "description (1)", "line3": "- Description 2"});
    expect(a).toMatchObject({"item4": "minecraft:chest", "item5": "minecraft:potion"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ background: '' });
    const photos = { background: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"item2": "minecraft:amethyst_shard", "item3": "minecraft:diamond"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60) + 1).toBe(429);
  }
});

it('T-TPL-C284-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [15, 45, 53, 64, 175, 200, 211, 223, 255, 274, 289, 315, 375, 383, 392, 400, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C284 原片已有空尾，末段按相邻帧间隔计时，保留最后一次可见曝光', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(win.duration * 60).toBeCloseTo(428, 9);
  expect(SEG.outEnd).toBe(427);
  for (const f of [7, 183, 213, 270, 271, 280, 371, 403, 404, 427]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  }
  expect(pose(403.25).visible).toBe(true);
  expect(pose(403.75).visible).toBe(false);
  expect(pose(SEG.outEnd).visible).toBe(false);
});
