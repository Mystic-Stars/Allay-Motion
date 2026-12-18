import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { gridPosition } from '../../packages/templates/_lib/src/nine-grid';
import { events, scaleAt } from '../../packages/templates/nine-cell-tracing/src/layout';
import { panelAt } from '../../packages/templates/nine-cell-tracing/src/panel';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/nine-cell-tracing/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});

it('T-TPL-C130-1 九格依次出现，五格演示不为剩余四格排事件', () => {
  expect(events(9)).toEqual({ inputs: [53, 56, 59, 62, 66, 70, 74, 78, 81], result: 88 });
  expect(events(5)).toEqual({ inputs: [53, 56, 59, 62, 66], result: 73 });
  expect(gridPosition(9, true).y).toBeGreaterThan(gridPosition(8, true).y + 72);
  expect(gridPosition(9, false).x).toBeGreaterThan(gridPosition(8, false).x + 72);
});

it('T-TPL-C130-2 单格成品晚于第一格七帧，保留单独的放大过冲', () => {
  const { inputs, result } = events(1);
  expect(inputs).toEqual([53]);
  expect(result).toBe(60);
  expect(scaleAt(59.49, 59, result, true)).toBe(0);
  expect(scaleAt(60, 60, result, true)).toBeCloseTo(0.1);
  expect(scaleAt(69, 69, result, true)).toBeGreaterThan(1);
});

it('T-TPL-C130-3 中英文预设及 238 帧时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ filled: 9, motionBlur: false }, { filled: 5 }]);
    for (const p of presets) expect(sanitizeParams(manifest.params!, p, { locale })).toEqual(p);
  }
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(238);
});

it('T-TPL-C130-4 每格前后帧和面板往返，停留时仍有反向摇摆', () => {
  for (const f of events(9).inputs) {
    expect(scaleAt(f - 1, f - 1, f, false)).toBe(0);
    expect(scaleAt(f, f, f, false)).toBeCloseTo(0.42);
    expect(scaleAt(f + 1, f + 1, f, false)).toBeCloseTo(0.715);
  }
  const p = panelAt(36);
  expect(p.x).toBeCloseTo(7.5);
  expect(panelAt(110).x).toBeCloseTo(-14.5);
  expect(p.angle * panelAt(90).angle).toBeLessThan(0);
  expect(panelAt(230).scale).toBe(0);
  expect(panelAt(36)).toEqual(p);
});

it('T-TPL-C130-5 第 98 帧原料格和成品槽各自对齐，竖屏不偏移', () => {
  const p = panelAt(98);
  const input = gridPosition(0, false), output = gridPosition(9, false);
  const x = (dx: number, dy: number) => 320 + p.x + p.scale * (dx * Math.cos(p.angle) + dy * Math.sin(p.angle));
  const y = (dx: number, dy: number) => 180 + p.y + p.scale * (dy * Math.cos(p.angle) - dx * Math.sin(p.angle));
  expect(Math.abs(x(input.x - 27.5, input.y) - 135)).toBeLessThan(1.5);
  expect(Math.abs(y(output.x, output.y - 44) - 142)).toBeLessThan(1.5);
  expect(gridPosition(0, true)).toEqual({ x: -55, y: -129 });
  expect(gridPosition(9, true)).toEqual({ x: 0, y: 144 });
});
