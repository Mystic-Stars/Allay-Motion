import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { fontOf } from '../../packages/templates/_lib/src/gui-kit';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { matAt, matBox, matLayers, SEG, wordLayout } from '../../packages/templates/solid-subtitle-mat/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/solid-subtitle-mat/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });

describe('T-TPL-C322 实底字幕垫', () => {
  it('T-TPL-C322-1 长短句两边各有相同内距，极短句圆角不过中线', () => {
    for (const w of [8, 415, 810]) {
      const b = matBox(w, 28, 14, 0);
      expect((b.width - w) / 2).toBe(14);
      expect(b.height).toBe(56);
    }
    expect(matBox(4, 28, 5, 12).radius).toBe(7);
  });
  it('T-TPL-C322-2 同色前景和底色保留对比描边及描边外内距', () => {
    const take = sanitizeParams(params, { ...d, ink: '#111111', back: '#111111', font: { family: 'embedded:default', outline: '#FFFFFF' } });
    expect(fontOf(take.font).outline).toBe('#FFFFFF');
    expect(matBox(120, 28, 14, 0, 3.7).width).toBeCloseTo(155.4);
  });
  it('T-TPL-C322-3 方角预设每边增加八个单位', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ radius: 0, padding: 22 });
      const widths = takes.map((p) => matBox(200, 28, Number(p.padding), Number(p.radius)).width);
      expect(widths[1]! - widths[0]!).toBe(16);
    }
  });
  it('T-TPL-C322-4 底垫持续放大到第 180 帧，淡出时保持宽度，支持跳时', () => {
    const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(win.duration * 60).toBeCloseTo(214);
    for (const [f, w] of [[12, 300], [52, 376], [120, 428], [180, 443], [208, 443], [52, 376]] as const) {
      expect(matAt(refFrameAt(f / 60, win, SEG)).scale * 443).toBeCloseTo(w);
    }
    expect(matAt(210).alpha).toBeGreaterThan(0);
    expect(matAt(211).alpha).toBe(0);
    expect(matAt(212).alpha).toBe(0);
    const alt = overlayWindows(30, 0.5, 1.4, 0.6);
    for (const f of [40, 41, 42, 193, 194, 195, 211, 41]) expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
  });
});

it('T-TPL-C322-5 字面与底垫同时淡入，保留第 211 帧薄底，随后透明', () => {
  const coverage = (n: number) => matLayers(n).opacity * matLayers(n).paper;
  expect(coverage(12)).toBeCloseTo(0.181, 3);
  expect(coverage(100)).toBe(0.75);
  expect(coverage(208)).toBeCloseTo(0.342, 3);
  expect(coverage(211)).toBeCloseTo(0.024, 3);
  expect(matLayers(211).ink).toBe(false);
  for (const n of [0, 212, 213, 214]) expect(coverage(n)).toBe(0);
  expect(d).toMatchObject({ back: '#000000', ink: '#FF3538' });
});

it('T-TPL-C322-6 单词间距相对原空格多一个字形像素，两端等量展开', () => {
  expect(wordLayout([120, 64, 216], 4)).toEqual({ width: 432, centers: [-160, -48, 112] });
  expect(wordLayout([240], 4)).toEqual({ width: 240, centers: [0] });
});
