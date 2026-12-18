import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, noteLines } from '../../packages/templates/viewfinder-note/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/viewfinder-note/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C318-1 右侧白字先到，图标最后进入', () => {
  expect(pose(7).right).toBe(6);
  expect(pose(13).right).toBe(223);
  expect(pose(13.5).right).toBe(233);
  expect(pose(18).right - 296).toBeCloseTo(2);
  expect(pose(36).right).toBe(376);
  expect(pose(37).right).toBe(377);
  expect(noteLines('One\nTwo\nThree')).toEqual(['One', 'Two Three']);
  expect(noteLines('View from the pass')).toEqual(['View from', 'the pass']);
  expect(CUES).toEqual([13]);
});
it('T-TPL-C318-2 字面与底边分别淡出，尾部静止', () => {
  expect(pose(489).right).toBe(pose(500).right);
  expect(pose(494).alpha).toBeCloseTo(0.628);
  expect(pose(494).inkAlpha).toBeCloseTo(0.8616, 3);
  expect(pose(498).inkAlpha).toBeCloseTo(0.5239, 3);
  expect(pose(500).alpha).toBeCloseTo(0.15);
  expect(pose(502).inkAlpha).toBe(0);
  expect(pose(502).visible).toBe(false);
});

it('T-TPL-C318-3 两种语言加载两组预设，参数可保存，默认 517 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"note": "PLAYER POV"});
    expect(a).toMatchObject({"skin": "minecraft:entity/player/wide/steve"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"stroke": 1, "inset": 25});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(517);
  }
});

it('T-TPL-C318-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [7, 8, 10, 13, 16, 19, 22, 26, 30, 36, 260, 489, 494, 498, 500, 502, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});
