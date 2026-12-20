import { frameCount } from '../../packages/engine/src/frames';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, noteAt, photoHeights, CUES } from '../../packages/templates/captioned-contact-sheet/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/captioned-contact-sheet/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C196-1 透视相纸先升后降，双相片错拍进入，右框后到', () => {
  expect(pose(1).top).toBeGreaterThan(360);
  expect(pose(2).top).toBe(351);
  expect(pose(10).top).toBe(207);
  expect(pose(25).iris).toBe(186);
  expect(pose(29).bottom + 0.075 * (395 - 229)).toBeCloseTo(337.45);
  expect(pose(75).top + pose(75).slope * (385 - 246)).toBeCloseTo(82, 0);
  expect(pose(75)).toMatchObject({ bottom: 248, baseline: 251 });
  expect(pose(110)).toMatchObject({ bottom: 343, baseline: 356 });
  expect(pose(150).outline - 287).toBe(132);
  expect(pose(160).outline - 621).toBe(76);
  expect(pose(185).outline - 621).toBe(266);
  expect(pose(200).outline).toBe(908);
  expect(pose(132).panel - 143.5).toBeGreaterThan(640);
  expect(pose(136).panel).toBe(705);
  expect(pose(143).panel).toBe(558);
  expect(pose(75).top).toBe(55);
  expect(pose(125).top).toBeGreaterThan(300);
  expect(pose(120).back).toBeGreaterThan(0);
  expect(pose(120).front).toBeLessThan(0);
  expect(pose(186).panel).toBe(459);
});
it('T-TPL-C196-2 三段旁注依次显现，收圆时最后一段已经完整', () => {
  expect([0, 1, 2].map(i => noteAt(202, i))).toEqual([1, 0, 0]);
  expect(noteAt(318, 2)).toBe(1);
  expect(pose(330).iris).toBe(90);
  expect(pose(349).iris).toBe(0);
});

it('T-TPL-C196-3 两种语言加载两组预设，参数可保存，默认 351 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"kicker": "THE ENDER", "title": "GOLEM", "caption": "This boss can be found in the End near dragon spawners.", "note1": "- This mob does 500%\nmore damage to players", "note2": "- Very rare drop of\n420 emerald blocks", "note3": "- Heals all nearby players\nwhen defeated."});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image1: '', image2: '', background: '' });
    const photos = { image1: 'file:00000000-0000-4000-8000-000000000001', image2: 'file:00000000-0000-4000-8000-000000000002', background: 'file:00000000-0000-4000-8000-000000000003' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"accent": "#61B3FF", "blank1": "#235599"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const seconds = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(seconds * 60).toBeCloseTo(350, 8);
    expect(frameCount(seconds, 60)).toBe(351);
  }
});

it('T-TPL-C196-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [10, 25, 40, 50, 75, 112, 120, 132, 147, 165, 185, 238, 313, 326, 330, 341, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C196-5 两张相纸分别落稳，行内前沿按参考帧展开', () => {
  expect(photoHeights(115).rear).toBe(201);
  expect(photoHeights(132)).toEqual({ front: 188, rear: 181 });
  expect(photoHeights(263)).toEqual({ front: 178, rear: 178 });
  expect(pose(263).angle).toBe(pose(300).angle);
  for (const [i, start] of [156, 214, 272].entries()) {
    expect(noteAt(start - 1, i)).toBe(0);
    expect(noteAt(start + 9, i)).toBeCloseTo(.31);
    expect(noteAt(start + 14, i)).toBeCloseTo(.51);
    expect(noteAt(start + 42, i)).toBe(1);
  }
});
