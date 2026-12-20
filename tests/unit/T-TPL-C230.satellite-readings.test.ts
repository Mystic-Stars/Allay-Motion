import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, aperture, readingAt, star, tagAt, wipeCenter, wipeSlope } from '../../packages/templates/satellite-readings/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/satellite-readings/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C230-1 各半径终点行距保持 43', () => {
  for (const radius of [40, 44, 72, 110]) expect([0, 1, 2].map(i => tagAt(135, i, radius).y)).toEqual([176, 219, 262]);
});

it('T-TPL-C230-2 浮动不影响文字位置', () => {
  expect(star(135, 72).y).not.toBe(star(155, 72).y);
  expect(tagAt(135, 2, 72)).toEqual(tagAt(155, 2, 72));
  expect(star(210, 72).span).toBe(26);
});

it('T-TPL-C230-5 每行从左至右显字，前后帧倒拖不串行', () => {
  for (const [row, first] of [34, 62, 87].entries()) {
    expect(readingAt(first, row, 0, 13).opacity).toBeGreaterThan(.8);
    expect(readingAt(first - 1, row, 0, 13).opacity).toBe(0);
    expect(readingAt(first + 11, row, 12, 13).opacity).toBe(0);
    expect(readingAt(first + 12, row, 12, 13).opacity).toBeGreaterThan(.8);
    expect(readingAt(first + 16, row, 12, 13).drop).toBe(0);
    expect(tagAt(first, row, 72).ring).toBeGreaterThan(0);
    expect(tagAt(first + 8, row, 72).ring).toBe(0);
  }
});

it('T-TPL-C230-6 两条扫描线上的斜擦交点与入场俯仰', () => {
  for (const [f, top, bottom] of [[1, 352, 260], [7, 295, 203], [14, 168, 76], [202, 110, 18], [206, 237, 145], [210, 339, 246], [211, 351, 259]] as const) {
    for (const [y, observed] of [[5, top], [355, bottom]] as const) {
      const x = wipeCenter - wipeSlope * (y + .5 - 180) - aperture(f);
      expect(Math.abs(x - observed)).toBeLessThan(1);
    }
  }
  expect(star(14, 72).pitch).toBeGreaterThan(star(40, 72).pitch);
  expect(aperture(212)).toBe(0);
});

it('T-TPL-C230-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'radius': 44});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C230-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 14, 33, 53, 54, 55, 194, 211]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C230-7 真实星面在斜擦口内提前出现，停留期间按实拍投影上下浮动', () => {
  expect(star(8, 72).scale).toBe(0);
  expect(star(9, 72).scale).toBeGreaterThan(0);
  for (const [f, x, y] of [[21,451.9,168.3],[40,452.2,164.4],[105,452.4,155],
    [135,452.4,159.2],[193,452.3,170.1],[105,452.4,155]] as const) {
    const p = star(f, 72);
    expect(Math.abs(p.x - x)).toBeLessThan(.5);
    expect(p.y).toBeCloseTo(y, 5);
    expect(p.xx * p.yy - p.xy * p.yx).toBeGreaterThan(.92);
  }
  expect(star(135, 72).xy).toBeCloseTo(-.13);
  expect(star(105, 110).y).toBeLessThan(star(105, 44).y);
});
