import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, aperture, exitCenter, panelAt, rodAt, staffAt } from '../../packages/templates/ability-tether/src/layout';
import { defaultInk } from '../../packages/templates/ability-tether/src/heading';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/ability-tether/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C169-1 正文出现前光点已到达对应卡片', () => {
  for (const second of [false, true]) {
    for (const f of [60, 61, 62, 65, 66, 67, 85, 86, 91]) {
      const p = panelAt(f, second, 'A');
      if (p.caption || p.body) expect(p.distance).toBe(91);
    }
  }
  expect(panelAt(86, false, 'A').body).toBeGreaterThan(0);
  expect(staffAt(42)).toMatchObject({ angle: 146, spin: 90, x: 109, y: 185 });
  expect(staffAt(58).scale).toBeCloseTo(0.8585);
  expect(staffAt(85)).toMatchObject({ scale: 1, angle: 74, spin: 0 });
  expect(panelAt(42, false).half).toBe(20);
  expect(panelAt(85, false)).toMatchObject({ half: 94, caption: 1, icon: 0 });
});

it('T-TPL-C169-2 空说明保留连线和能力名，开孔边界可逆', () => {
  expect(panelAt(150, true, ' ')).toMatchObject({ body: 0, distance: 91, caption: 1 });
  expect(aperture(273.5)).toBe(372);
  const pose = panelAt(134, false);
  expect(panelAt(133, false).icon).toBe(0);
  expect(pose.icon).toBeGreaterThan(0);
  expect(panelAt(146, true).icon).toBe(0);
  expect(panelAt(147, true).icon).toBe(pose.icon);
  expect(aperture(280)).toBe(56);
  expect(aperture(286)).toBeCloseTo(178.75);
  expect(aperture(292)).toBeCloseTo(258.1);
  expect(aperture(300)).toBeCloseTo(315.4);
  expect(panelAt(134, false)).toEqual(pose);
});

it('T-TPL-C169-5 退场上下弦不对称，反向拖动仍按同一圆心扩张', () => {
  for (const [f, y, l, r] of [[284, 180, 183, 462], [286, 120, 155, 487], [288, 180, 109, 534],
    [292, 240, 69, 575], [300, 1, 68, 577], [300, 358, 57, 588]] as const) {
    const dx = Math.sqrt(aperture(f) ** 2 - (y + .5 - exitCenter.y) ** 2);
    expect(Math.abs(exitCenter.x - dx - (l + 1))).toBeLessThanOrEqual(1);
    expect(Math.abs(exitCenter.x + dx - r)).toBeLessThanOrEqual(1);
  }
  for (let f = 319; f > 274; f--) expect(aperture(f)).toBeGreaterThan(aperture(f - 1));
});

it('T-TPL-C169-6 仅默认字串和字体样式使用金色衬线及手绘符号', () => {
  const font = { family: 'embedded:sans' };
  expect(defaultInk('The GEM STAFF', font)).toBe(true);
  expect(defaultInk('The GEM STAFF', { ...font, italic: true })).toBe(false);
  expect(defaultInk('The GEM STAFF', { family: 'minecraft:default' })).toBe(false);
  expect(defaultInk('标题', font)).toBe(false);
  expect(defaultInk('arcane power', { family: 'minecraft:alt' }, true)).toBe(true);
  expect(defaultInk('arcane power', { family: 'minecraft:alt', shadow: true }, true)).toBe(false);
});

it('T-TPL-C169-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true, crystalArt: false, item: 'minecraft:blaze_rod', title: 'The GEM STAFF' });
    expect(alternate).toMatchObject({'pulse': 5});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C169-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 11, 24, 59, 60, 61, 62, 74, 273, 274, 287]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C169-7 走光先于能力名，左侧 f56 和右侧 f61 已经起字', () => {
  for (const delay of [0, 5]) {
    const panel = (f: number) => panelAt(f + delay, delay > 0);
    expect(panel(54).arrived).toBe(false);
    expect(panel(55)).toMatchObject({ distance: 91, caption: 0 });
    expect(panel(56).caption).toBeCloseTo(.13);
    expect(panel(61).caption).toBeCloseTo(.38);
    expect(panel(85).caption).toBe(1);
  }
});

it('T-TPL-C169-8 烈焰棒在底幕之前出现，侧身有厚度，扫光在停稳前结束', () => {
  expect(staffAt(9).scale).toBe(0);
  expect(staffAt(10).scale).toBeGreaterThan(0);
  expect(aperture(13)).toBe(0);
  expect(aperture(14)).toBeGreaterThan(0);
  expect(rodAt(42).depth).toBeGreaterThan(rodAt(85).depth);
  expect(rodAt(85).height * 259).toBeCloseTo(271.95);
  expect([55, 63, 71, 63].map(f => rodAt(f).flash)).toEqual([0, 1, 0, 1]);
});
