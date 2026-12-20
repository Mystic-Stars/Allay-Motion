import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, layout, sample } from '../../packages/templates/two-tone-inlay/src/layout';
import { bounds, inkField } from '../../packages/templates/two-tone-inlay/src/ink';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/two-tone-inlay/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const timing = refDurations(SEG);
const win = overlayWindows(60, timing.inDuration, timing.hold, timing.outDuration);

describe('T-TPL-C161 双色嵌字', () => {
  it('T-TPL-C161-1 双语默认值、预设与首尾端点', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(values).toMatchObject({ ...timing, line: 'Pixelated', font: { family: 'minecraft:default' } });
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(299);
    expect(refFrameAt(0, win, SEG)).toBeCloseTo(0);
    expect(refFrameAt(win.duration, win, SEG)).toBeCloseTo(298);
  });

  it('T-TPL-C161-2 参考片 284 逐字弹起、摆动、回落的实测位置', () => {
    const centers = layout([6, 2, 6, 6, 3, 6, 4, 6, 6]).centers.map(x => x + 320);
    expect(centers).toEqual([131, 171, 211, 267, 311, 355, 403, 451, 507]);
    expect(sample(0, 0, 9).opacity).toBe(0);
    expect(sample(1, 0, 9).size).toBeCloseTo(6.34, 1);
    expect(sample(1, 2, 9).opacity).toBeGreaterThan(0);
    expect(sample(2, 3, 9).opacity).toBe(0);
    expect(sample(3, 3, 9).opacity).toBeGreaterThan(0);
    expect(sample(15, 8, 9).opacity).toBe(0);
    expect(sample(16, 8, 9).opacity).toBeGreaterThan(0);
    for (const [i, n] of [[0, 10], [4, 20], [8, 31], [8, 273], [0, 287]] as const) {
      expect(sample(n, i, 9).size).toBeCloseTo(9.2, 1);
      expect(sample(n, i, 9).size).toBeGreaterThan(sample(n - 1, i, 9).size);
      expect(sample(n, i, 9).size).toBeGreaterThan(sample(n + 1, i, 9).size);
    }
    for (const [n, i, x, y] of [
      [10, 0, 124.84, 175.76], [20, 8, 505.82, 202.19], [149, 0, 134.68, 179.31],
      [149, 5, 350.52, 180.2], [205, 3, 270.57, 179.7], [278, 8, 510.5, 184.31],
    ] as const) {
      const pose = sample(n, i, 9);
      expect(Math.abs(centers[i]! + pose.dx - x)).toBeLessThan(.8);
      expect(Math.abs(180 + pose.dy - y)).toBeLessThan(.8);
    }
    expect(sample(282, 8, 9).opacity).toBeGreaterThan(0);
    expect(sample(283, 8, 9).opacity).toBe(0);
    expect(sample(296, 0, 9).opacity).toBeGreaterThan(0);
    expect(sample(297, 0, 9).opacity).toBe(0);
  });

  it('T-TPL-C161-3 两字一换色，宽度自适应，实心笔画与投影分离', () => {
    expect(manifest.presets![1]!.params).toEqual({ split: .72 });
    expect(Array.from({ length: 9 }, (_, i) => sample(149, i, 9).pair)).toEqual([0, 0, 1, 1, 0, 0, 1, 1, 0]);
    expect(layout([]).centers).toEqual([]);
    expect(layout(Array<number>(40).fill(8)).scale * 359 * 8).toBeCloseTo(540);
    const mark = { width: 6, height: 6, data: new Uint8Array(36) };
    expect(bounds(mark).height).toBe(0);
    mark.data.fill(1, 12, 24);
    const box = bounds(mark);
    expect(box).toEqual({ left: 0, top: 2, width: 6, height: 2 });
    const field = inkField(mark, box);
    const mid = 4 * (field.width * (field.height / 2) + field.width / 2);
    expect(field.rgba[mid]).toBeGreaterThan(128);
    const above = mid - 4 * field.width * 8;
    expect(field.rgba[above]).toBeLessThan(128);
    expect(field.rgba[above + 1]).toBeGreaterThan(0);
  });

  it('T-TPL-C161-4 事件前后逐帧对齐，倒放可复现，变速保留首尾快门余量', () => {
    for (const event of [1, 3, 16, 20, 31, 149, 273, 282, 287, 296, ...CUES]) {
      for (const frame of [event - 1, event, event + 1]) {
        const f = refFrameAt(frame / 60, win, SEG);
        expect(f).toBeCloseTo(frame);
        const before = sample(f, 0, 9);
        sample(SEG.outEnd, 0, 9);
        expect(sample(f, 0, 9)).toEqual(before);
      }
    }
    for (const fps of [24, 60]) {
      const changed = overlayWindows(fps, .22, 1.3, .41);
      expect(refFrameAt(.5 / fps, changed, SEG)).toBeLessThan(SEG.inStart);
      expect(refFrameAt(changed.duration - .5 / fps, changed, SEG)).toBeGreaterThan(SEG.outEnd);
      for (const frame of CUES) {
        expect(refFrameAt(timeAtRef(frame, changed, SEG), changed, SEG)).toBeCloseTo(frame);
      }
    }
  });
});

it('T-TPL-C161-5 下方孤立横笔的上缘高光不能被上一行的软影吃掉', () => {
  const bitmap = { width: 10, height: 16, data: new Uint8Array(160) };
  bitmap.data.fill(1, 0, 20);
  bitmap.data.fill(1, 110, 130);
  const field = inkField(bitmap, bounds(bitmap));
  const offset = (y: number) => ((40 + y) * field.width + 60) * 4;
  for (const row of [0, 44]) {
    expect(field.rgba[offset(row) + 2]).toBe(255);
    expect(field.rgba[offset(row + 4) + 2]).toBeLessThan(40);
    expect(field.rgba[offset(row - 1) + 2]).toBe(0);
    expect(field.rgba[offset(row - 1) + 1]).toBeGreaterThan(0);
  }
  expect(field.rgba[offset(22)]).toBeLessThan(128);
});
