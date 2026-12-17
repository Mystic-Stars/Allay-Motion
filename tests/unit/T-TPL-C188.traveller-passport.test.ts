import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, nameRows, CUES } from '../../packages/templates/traveller-passport/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/traveller-passport/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C188-1 长名在上部均分两行，序号仍独立', () => {
  expect(nameRows('ABCDEFGHIJK')).toEqual(['ABCDEF','GHIJK']);
  expect(nameRows('旅人')).toEqual(['旅人','']);
});
it('T-TPL-C188-2 空肖像保留卡片，末段按比例收回', () => {
  expect(manifest.params!.find(x => x.key === 'portrait')?.default).toBe('');
  expect(pose(86).scale).toBe(1);
  expect(pose(2).scale).toBeCloseTo(109 / 261.4, 3);
  expect(pose(95).y).toBe(172);
  expect(pose(95).angle).toBeCloseTo(-0.015875, 6);
  expect(pose(150).angle).toBeCloseTo(-0.028778, 5);
  expect(pose(152).scale).toBeGreaterThan(pose(155).scale);
  expect(pose(165).scale).toBeCloseTo(0.706);
  expect(pose(168).scale).toBeCloseTo(0.26);
  expect(pose(144).scale).toBeGreaterThan(pose(140).scale);
  expect(pose(168.25).visible).toBe(true);
  expect(pose(168.5).visible).toBe(false);
  expect(pose(169).visible).toBe(false);
});

it('T-TPL-C188-3 两种语言加载两组预设，参数可保存，默认 172 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"name": "PLAYER", "role": "INSTANT", "label": "NEGATIVE", "subtitle": "THE DEADLIEST", "footer": "member.net"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ portrait: '' });
    const photos = { portrait: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"serial": 4072});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(172);
  }
});

it('T-TPL-C188-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [1, 6, 14, 22, 35, 55, 95, 150, 160, 164, 167, 168, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C188-5 软影的横向峰与卡片的缩放峰分别取样', () => {
  expect(pose(95)).toMatchObject({ shadowX: 21.1, shadowY: 20.4, shadowShift: 0.53 });
  expect(pose(151).shadowX).toBeGreaterThan(pose(150).shadowX);
  expect(pose(151).shadowX).toBeGreaterThan(pose(152).shadowX);
  expect(pose(151).scale).toBeLessThan(pose(152).scale);
  expect(pose(152).shadowY).toBeLessThan(pose(144).shadowY);
  expect(pose(151.5).shadowX).toBeCloseTo(21.34);
});
