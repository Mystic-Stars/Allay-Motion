import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, captionAt, lamps, onPanel } from '../../packages/templates/twin-light-inspection/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/twin-light-inspection/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C258-1 关闭第二光源仍切换标注', () => {
  expect([139, 140, 141, 139].map(f => lamps(f, 12, false).index)).toEqual([0, 1, 1, 0]);
  expect(lamps(156, 12, false).second).toBe(0);
  expect(lamps(156, 12, true).second).toBe(1);
});

it('T-TPL-C258-5 首字和末字相隔十五帧，弹起后字距回落', () => {
  for (const count of [4, 9, 40]) {
    expect(captionAt(31, 0, count).scale).toBe(0);
    expect(captionAt(32, 0, count).y).toBe(83);
    expect(captionAt(40, 0, count).scale).toBeGreaterThan(1);
    expect(captionAt(46, count - 1, count).scale).toBe(0);
    expect(captionAt(47, count - 1, count).scale).toBeGreaterThan(0);
    expect(captionAt(53, 0, count).spread).toBeCloseTo(1.04);
    expect(captionAt(100, count - 1, count)).toEqual({ y: 62, spread: 1, scale: 1 });
  }
});

it('T-TPL-C258-6 一帧内两次曝光共用标题，光强仍按子帧变化', () => {
  for (const enabled of [false, true]) {
    for (const dt of [-.25, .25]) {
      expect(lamps(140 + dt, 30, enabled, 140).index).toBe(1);
      expect(lamps(139 + dt, 30, enabled, 139).index).toBe(0);
    }
  }
  expect(lamps(139.75, 30, true, 140).second).toBeLessThan(lamps(140.25, 30, true, 140).second);
});

it('T-TPL-C258-2 灯束在金框内', () => {
  expect(onPanel(202, 166)).toBe(true);
  expect(onPanel(202, 167)).toBe(false);
  expect(lamps(271, 30, true).top).toBe(96);
});

it('T-TPL-C258-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'angle': 12, 'secondLamp': false});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C258-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 12, 29, 139, 140, 141, 271]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C258-7 变半径弧幕按中线与两侧的弦同时开合，暖光在弓梢到位后才照足', () => {
  for (const [f, y, side, expected] of [[7, 167, 240, 237], [10, 92, 280, 172],
    [15, 16, 240, 64], [267, 25, 240, 74], [271, 101, 240, 160], [277, 316, 120, 340]] as const) {
    const p = lamps(f, 30, true);
    expect(Math.abs(p.edge - y)).toBeLessThan(1);
    const chord = p.centerY - Math.sqrt((p.centerY - p.edge) ** 2 - side ** 2);
    expect(Math.abs(chord - expected)).toBeLessThan(1);
  }
  expect(lamps(280, 30, true).edge).toBeLessThan(360);
  expect(lamps(281, 30, true).edge).toBeGreaterThan(360);
  expect(lamps(20, 30, true)).toMatchObject({ fall: 103, size: 152, power: .13 + (.24 - .13) * 5 / 9 });
  expect(lamps(64, 30, true)).toMatchObject({ fall: 0, size: 185 });
  expect(lamps(80, 30, true).power).toBe(1);
  for (const f of [124, 135, 140, 156, 135]) {
    const p = lamps(f, 30, true);
    expect(p.first + p.second).toBeCloseTo(1, 12);
  }
});
