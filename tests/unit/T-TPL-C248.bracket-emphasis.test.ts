import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, character, lineWidth, sample, strokeAt } from '../../packages/templates/bracket-emphasis/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/bracket-emphasis/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C248 框选关键词', () => {
  it('T-TPL-C248-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    const defs = manifest.params!;
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(values).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
  });
  it('T-TPL-C248-2 参考片 190 关键事件', () => {
    expect(sample(2).visible).toBe(false);
    expect(sample(3)).toMatchObject({ visible: true, tail: 202, head: 208 });
    expect(sample(7).panel).toBeCloseTo(20 / 338);
    expect(sample(21).head - 456).toBe(13);
    expect(sample(30).head - 912).toBe(68);
    expect(sample(55)).toMatchObject({ panel: 1, y: 12.4, head: 1263 });
    expect(sample(362).fade).toBe(1);
    expect(sample(372).fade).toBeCloseTo(1 / 11);
    expect(sample(373).fade).toBe(0);
  });
  it('T-TPL-C248-5 三行独立起跳、描边沿矩形前进，成片两端计入 374 帧', () => {
    const durations = refDurations(SEG);
    const win = overlayWindows(60, durations.inDuration, durations.hold, durations.outDuration);
    expect(win.duration * 60).toBeCloseTo(373);
    for (let i = 0; i < 374; i++) expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i);
    for (const [i, first] of [17, 21, 32].entries()) {
      expect(character(first - 1, i, 0).scale).toBe(0);
      expect(character(first, i, 0).scale).toBeGreaterThan(0);
      expect(character(first, i, .8).scale).toBe(0);
      expect(character(60, i, 1)).toEqual({ scale: 1, lift: 0 });
    }
    expect(strokeAt(0, -3, 105).size).toBe(0);
    expect(strokeAt(0, 109, 105).size).toBe(1);
  });
  it('T-TPL-C248-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
    for (const fps of [24, 60]) {
      const win = overlayWindows(fps, .22, 1.3, .41);
      expect(refFrameAt(.5 / fps, win, SEG)).toBeLessThan(SEG.inStart);
      expect(sample(refFrameAt(.5 / fps, win, SEG)).visible).toBe(false);
      expect(refFrameAt(win.duration - .5 / fps, win, SEG)).toBeGreaterThan(SEG.outEnd);
      for (const frame of CUES) {
        const t = timeAtRef(frame, win, SEG);
        expect(refFrameAt(t, win, SEG)).toBeCloseTo(frame);
        const before = sample(frame);
        sample(SEG.outEnd);
        expect(sample(frame)).toEqual(before);
      }
    }
  });
  it('T-TPL-C248-4 空行与长行遵守安全宽度', () => {
    expect(lineWidth(0, 144, 100)).toBe(0);
    expect(lineWidth(100, 144, 100)).toBe(144);
    expect(lineWidth(2000, 144, 100)).toBe(540);
  });
});

it('T-TPL-C248-6 三行收紧后的字框与底边、短行和窄框模式', async () => {
  const { lineMetrics, panelMetrics } = await import('../../packages/templates/bracket-emphasis/src/layout');
  const lines = [0, 1, 2].map(row => lineMetrics(row, 154));
  expect(lines.map(m => m.center)).toEqual([37, 63.8, 90.5]);
  expect(lines.map(m => m.width)).toEqual([319, 319, 317]);
  expect(lineMetrics(2, 0).width).toBe(0);
  expect(lineMetrics(1, 999).width).toBe(540);
  const full = panelMetrics(320, false);
  expect(full.width).toBe(351);
  expect(sample(100).y + full.height).toBeCloseTo(117, 6);
  expect(panelMetrics(110, true)).toMatchObject({ width: 141, height: 34, bodyHeight: 19.5 });
});
