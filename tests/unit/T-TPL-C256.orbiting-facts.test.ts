import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { blockHeading } from '../../packages/templates/orbiting-facts/src/heading';
import { SEG, leader, noteAt, smokeAt, smokeProfile, specimen } from '../../packages/templates/orbiting-facts/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/orbiting-facts/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C256-1 空说明隐藏整组', () => {
  expect(specimen(25)).toMatchObject({ lift: 69, x: -222 });
  expect(specimen(301).edge).toBe(41);
  expect(leader(195, true, 82, ' ').shown).toBe(false);
  expect(leader(195, false, 82, 'B').shown).toBe(true);
});

it('T-TPL-C256-2 浮动时线头与局部点保持同距', () => {
  for (const f of [74, 75, 76, 195, 75]) { const p = specimen(f), a = leader(f, true, 112, 'A');
  expect(Math.hypot(p.x - a.x, p.y - a.y)).toBeCloseTo(81);
  expect(a.end - a.x).toBeCloseTo(112);
  for (const top of [true, false]) {
    const max = leader(f, top, 124, 'A');
    expect(max.end).toBeLessThanOrEqual(-20);
    expect(max.end).toBeGreaterThan(max.x);
  }
  }
});

it('T-TPL-C256-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(standard).toMatchObject({ heading: 'GOBLIN', name: 'BLADE' });
    expect(alternate).toMatchObject({'reach': 112});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C256-5 烟缕从下往上铺开，能力标题与三行说明分开揭字', () => {
  expect(smokeAt(11)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(smokeAt(17)).toEqual([3, 16, 25, 42, 49, 66]);
  expect(smokeAt(25)).toEqual([72, 86, 97, 100, 100, 100]);
  expect(smokeAt(34)).toEqual([100, 100, 100, 100, 100, 100]);
  expect(noteAt(75, 0)).toBe(0);
  expect(noteAt(76, 0)).toBeGreaterThan(0);
  expect(noteAt(90, 2)).toBe(0);
  expect(noteAt(90, 3)).toBeGreaterThan(0);
  expect([1, 2, 3].map(i => noteAt(100, i))).toEqual([1, 0.8, 0.79]);
});

it('T-TPL-C256-6 默认立体字保留窄孔、字间空隙和自选字体回退', () => {
  const font = { family: 'embedded:default', bold: true };
  const face = blockHeading('BLADE', font)!;
  expect([face.width, face.height]).toEqual([207, 35]);
  const at = (x: number, y: number) => face.data[y * face.width + x];
  for (let y = 0; y < 35; y++) {
    for (const x of [39, 40, 41, 81, 82, 83, 123, 124, 125, 165, 166, 167]) expect(at(x, y)).toBe(0);
  }
  expect([at(18, 9), at(18, 17), at(18, 22)]).toEqual([0, 255, 0]);
  expect([at(99, 11), at(100, 11), at(107, 11)]).toEqual([255, 0, 255]);
  expect(blockHeading('GOBLIN', font)?.width).toBe(226);
  expect(blockHeading('浮签', font)).toBeNull();
  expect(blockHeading('BLADE', { ...font, bold: false })).toBeNull();
  expect(blockHeading('BLADE', { ...font, family: 'minecraft:default' })).toBeNull();
});

it('T-TPL-C256-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 17, 25, 48, 63, 74, 75, 76, 85, 100, 296]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C256-7 展板两次下浮，收尾逐帧加速且开孔不提前连片', () => {
  expect([75, 100, 135, 171, 195, 219, 255, 285, 135].map(f => specimen(f).lift))
    .toEqual([0, 5, 15, 5, 0, 5, 14, 7, 15]);
  expect([311, 312, 313, 314, 315, 316, 317, 318].map(f => specimen(f).edge))
    .toEqual([191, 218, 248, 283, 324, 374, 434, 519]);
  expect(smokeProfile(16)[3]).toBe(14);
  expect(smokeProfile(20)[4]).toBe(80);
  expect(smokeProfile(34)).toEqual([100, 100, 100, 100, 100, 100]);
  expect(specimen(285).scale).toBeGreaterThan(specimen(195).scale);
});
