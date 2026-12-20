import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, lineWidth, sample, trackingAt } from '../../packages/templates/signal-footnote/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/signal-footnote/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C245 断讯脚注', () => {
  it('T-TPL-C245-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    const defs = manifest.params!;
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      const durations = refDurations(SEG);
      expect(values).toMatchObject(durations);
      const seconds = durations.inDuration + durations.hold + durations.outDuration;
      expect(SEG.outEnd).toBe(90);
      expect(seconds * 60).toBeCloseTo(91, 8);
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
  });
  it('T-TPL-C245-2 第 42 帧硬切，字面和符文独立扩张，回拖恢复前句', () => {
    const first = sample(41);
    expect(first).toMatchObject({ second: false, width: 254, echo: 0, center: 181.8 });
    expect(sample(41.99).second).toBe(false);
    expect(sample(42)).toMatchObject({ second: true, width: 204, height: 36.5, center: 180, echo: 1 });
    expect(sample(43).width).toBeCloseTo(205.25);
    expect(sample(55)).toMatchObject({ width: 217, runeWidth: 303, echo: .64 });
    expect(sample(75)).toMatchObject({ width: 223, runeWidth: 389 });
    expect(sample(89).width).toBeGreaterThan(225);
    expect(sample(89).echo).toBeLessThan(.06);
    expect(sample(41)).toEqual(first);
    expect(sample(41.85, 42).second).toBe(true);
  });
  it('T-TPL-C245-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
    for (const fps of [24, 60]) {
      const win = overlayWindows(fps, .22, 1.3, .41);
      expect(refFrameAt(.5 / fps, win, SEG)).toBeLessThan(SEG.inStart);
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
  it('T-TPL-C245-4 两行分别测量，预设关闭偏移并下移，默认重点词粗体和符文可替换', () => {
    expect(lineWidth(0, 246, 130)).toBe(0);
    expect(lineWidth(130, 246, 130)).toBe(246);
    expect(lineWidth(82, 217, 82)).toBe(217);
    expect(lineWidth(2000, 246, 130)).toBe(520);
    expect(manifest.presets![1]!.params).toMatchObject({ offset: 0, low: true });
    expect(defaultParams(manifest.params!, { locale: 'en' })).toMatchObject({
      first: 'Everything is', second: 'Random', ink: '#EC17F5',
      font: { family: 'minecraft:default' },
      accentFont: { family: 'minecraft:default', bold: true },
      runeFont: { family: 'minecraft:alt' },
    });
  });

  it('T-TPL-C245-5 行中竖笔先行，90 帧紫字完整，91 帧留作透明端点', () => {
    const d = refDurations(SEG);
    const w = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    expect(timeAtRef(90, w, SEG) * 60).toBeCloseTo(90, 8);
    expect(w.duration - timeAtRef(90, w, SEG)).toBeCloseTo(1 / 60, 10);
    expect(sample(90)).toMatchObject({ second: true, width: 226, runeWidth: 424 });
    expect(trackingAt(1, false).shift).toBeCloseTo(3.9);
    expect(trackingAt(41, false).shift).toBeLessThan(0);
    expect(trackingAt(42, true).shift).toBeCloseTo(2.8);
    expect(trackingAt(55, true).shift).toBeGreaterThan(trackingAt(70, true).shift);
    expect(trackingAt(90, true).shift).toBe(0);
  });
});
