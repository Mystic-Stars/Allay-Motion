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
