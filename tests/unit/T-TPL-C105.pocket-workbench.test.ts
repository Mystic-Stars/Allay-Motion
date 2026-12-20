import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { arrivals, digitAnchor, gridShift, iconMetrics, pieceAt, position, SEG, slideAt } from '../../packages/templates/pocket-workbench/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/pocket-workbench/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});
const starts = arrivals(Number(defaults.fillGap));

it('T-TPL-C105-1 四种原料先露出，成品第 25 帧出现，角标另起一拍', () => {
  expect(starts).toEqual([6, 8, 9, 12, 25]);
  const scales = starts.map((start, i) => pieceAt(i, start, 24, 24).scale);
  expect(scales.filter((s) => s > 0)).toHaveLength(4);
  expect(scales[4]).toBe(0);
  expect(pieceAt(4, 25, 25, 25).scale).toBeCloseTo(0.01);
  // 参考片 303：第 46–48 帧过冲 1.084，第 54 帧回到 1
  expect(pieceAt(4, 25, 47, 47).scale).toBeCloseTo(1.084);
  expect(pieceAt(4, 25, 54, 54).scale).toBe(1);
  expect(pieceAt(4, 25, 45, 45).scale).toBeGreaterThan(1);
  expect(pieceAt(3, 12, 18.49, 18).digit).toBe(0);
  expect(pieceAt(3, 12, 19, 19).digit).toBeGreaterThan(0);
});

it('T-TPL-C105-2 竖屏保持两列两排，成品移至下方', () => {
  const inputs = [0, 1, 2, 3].map((i) => position(i, true));
  expect(inputs.map((p) => p.x)).toEqual([-50, 49.5, -50, 49.5]);
  expect(new Set(inputs.map((p) => p.y)).size).toBe(2);
  expect(position(4, true).y).toBeGreaterThan(inputs[3]!.y + 100);
  expect(position(4, false).x).toBe(163);
});

it('T-TPL-C105-3 双语预设改变先后间隔，零间隔也保留成品独立节拍', () => {
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ fillGap: 0.09, motionBlur: true }, { fillGap: 0.03 }]);
    expect(arrivals(Number(presets[1]!.fillGap))[3]).toBeCloseTo(8);
    for (const p of presets) expect(sanitizeParams(manifest.params!, p, { locale })).toEqual(p);
  }
  expect(arrivals(0)).toEqual([6, 6, 6, 6, 19]);
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(117);
});

it('T-TPL-C105-4 快门跨界、变速和跳时均保持出场顺序，灰底和格子分开减速', () => {
  const win = overlayWindows(30, 1, 2.5, 0.6);
  starts.forEach((start, i) => {
    const f = refFrameAt(timeAtRef(start, win, SEG), win, SEG);
    const sample = () => pieceAt(i, start, f, f);
    const first = sample();
    expect(pieceAt(i, start, f - 0.1, f - 1).scale).toBe(0);
    expect(first.scale).toBeGreaterThan(0);
    expect(pieceAt(i, start, f + 1, f + 1).scale).toBeGreaterThan(first.scale);
    expect(sample()).toEqual(first);
  });
  expect(slideAt(26)).toMatchObject({ edge: 0, offset: 8 });
  expect(slideAt(58)).toEqual({ edge: 0, offset: 0, zoom: 1 });
  expect(slideAt(98).edge + 639).toBe(558);
  expect(slideAt(104).edge + 639).toBe(263);
});

it('T-TPL-C105-5 灰底与格子各自减速，左槽和成品槽的边缘按帧对齐', () => {
  for (const [f, edge, left, result] of [
    [18, 45.64, 140.2, 480.73], [26, 0, 94.64, 436.12], [28, 0, 90.83, 432.54],
    [30, 0, 89.14, 430.98], [58, 0, 86.85, 431.75], [85, 0, 84.66, 432.75],
    [88, 0, 81.44, 429.73], [90, 0, 75.06, 423.64], [93, -13.78, 57.8, 406.39],
  ] as const) {
    const p = slideAt(f);
    const center = 320 + p.edge + gridShift(p, false);
    expect(Math.abs(p.edge - edge)).toBeLessThan(1);
    expect(Math.abs(center + (position(0, false).x - 49.75) * p.zoom - left)).toBeLessThan(1);
    expect(Math.abs(center + (position(4, false).x - 51.5) * p.zoom - result)).toBeLessThan(1);
    expect(gridShift(p, true)).toBe(p.offset);
  }
  expect(slideAt(2).edge).toBe(613);
  expect(slideAt(108).edge).toBeCloseTo(-550.4);
});

it('T-TPL-C105-6 原版物品按各自留白居中，换物不继承成品补偿，数字右下角不漂移', () => {
  expect(iconMetrics('minecraft:trial_key', false)).toEqual({ size: 78, dx: 0, dy: 0.7 });
  expect(iconMetrics('minecraft:slime_ball', true)).toEqual({ size: 118, dx: -3, dy: -1 });
  expect(iconMetrics('minecraft:slime_ball', false)).toEqual({ size: 84, dx: 0, dy: 0 });
  expect(iconMetrics('minecraft:emerald', true)).toEqual({ size: 94, dx: 0, dy: 0 });
  for (const f of [10, 11, 13, 19, 21, 31, 58]) {
    const s = pieceAt(0, 6, f, f).digit;
    expect(s).toBeGreaterThan(0);
    expect(digitAnchor(s).x - 3.4 * s).toBeCloseTo(40, 8);
    expect(digitAnchor(s).y + 10.2 * s).toBeCloseTo(40, 8);
  }
  expect(defaults).toMatchObject({ font: { shadow: true }, shadow: 0.43, resultTint: '#79FFC6' });
  for (const key of ['shadow', 'resultTint']) {
    expect(manifest.params!.find(p => p.key === key)?.label).toMatchObject({
      'zh-CN': expect.stringMatching(/\S/), en: expect.stringMatching(/\S/),
    });
  }
});
