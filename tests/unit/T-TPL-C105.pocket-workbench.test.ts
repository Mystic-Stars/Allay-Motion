import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { arrivals, pieceAt, position, SEG, slideAt } from '../../packages/templates/pocket-workbench/src/layout';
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
