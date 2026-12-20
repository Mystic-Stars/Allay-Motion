import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, advance, entry, inkSize, lineWidth, sample } from '../../packages/templates/signal-opening/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/signal-opening/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C244 失真开场题', () => {
  it('T-TPL-C244-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('title');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    const defs = manifest.params!;
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      const durations = refDurations(SEG);
      expect(values).toMatchObject(durations);
      const seconds = durations.inDuration + durations.hold + durations.outDuration;
      expect(seconds * 60).toBeCloseTo(140);
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
  });
  it('T-TPL-C244-2 逐字起跳、硬切、字宽收敛和右侧擦除', () => {
    expect(entry(0, 6)).toEqual({ start: 0, end: 1 });
    expect(entry(4, 6)).toEqual({ start: 7, end: 11 });
    expect(entry(5, 6)).toEqual({ start: 13, end: 20 });
    expect(sample(28)).toMatchObject({ second: false, width: 147 });
    expect(sample(52)).toMatchObject({ second: false, width: 158 });
    expect(sample(53)).toMatchObject({ second: true, width: 270, height: 35 });
    expect(sample(54).width).toBe(276);
    expect(sample(72)).toMatchObject({ width: 358, height: 40 });
    expect(sample(108)).toEqual(sample(117));
    expect([123, 124, 125, 126, 127, 128].map(f => sample(f).edge)).toEqual([542, 493, 436, 358, 240, 82]);
    expect(sample(130).edge + sample(130).softness).toBeLessThan(0);
    expect(sample(52.8, 53).second).toBe(true);
    expect(sample(52.99).second).toBe(false);
  });
  it('T-TPL-C244-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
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
  it('T-TPL-C244-4 引句和主标题的字号独立，长行有安全宽度，零偏移预设保留章号', () => {
    expect(lineWidth(0, 147, 62)).toBe(0);
    expect(lineWidth(62, 147, 62)).toBe(147);
    expect(lineWidth(130, 396, 130)).toBe(396);
    expect(lineWidth(2000, 396, 130)).toBe(520);
    expect(manifest.presets![1]!.params).toMatchObject({ chapter: 1, showChapter: true, offset: 0 });
    expect(defaultParams(manifest.params!, { locale: 'en' })).toMatchObject({
      headline: 'MINESHAFT', subtitle: 'This is', ink: '#92FF58',
      font: { family: 'minecraft:default' },
    });
  });

  it('T-TPL-C244-5 单独栅格化的空格恢复词间距，切题后单独修正边界', () => {
    const cells = [12, 12, 4, 12, 2, 4, 10].reduce((x, w, i) => x + advance(w, i === 4, 0), 0);
    expect(cells).toBe(62);
    expect(advance(2, true, 0)).toBe(8);
    expect(advance(12, true, 0)).toBe(12);
    expect(advance(12, false, 4)).toBe(15);
    expect(inkSize(cells, sample(28)).width).toBe(147);
    expect(inkSize(cells, sample(52)).width).toBe(158);
    expect(inkSize(130, sample(53))).toEqual({ width: 269, height: 34.5 });
    expect(inkSize(130, sample(108))).toEqual({ width: 395, height: 42 });
    expect(inkSize(0, sample(108)).width).toBe(0);
    expect(sample(127).edge).toBeGreaterThan(122);
    expect(sample(128).edge + sample(128).softness).toBeLessThan(122);
  });
});
