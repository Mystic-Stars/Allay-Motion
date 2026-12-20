import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, faceMetrics, fitLine, spacing, srgbChannels, sample } from '../../packages/templates/chromatic-handoff/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/chromatic-handoff/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C246 渐色换句', () => {
  it('T-TPL-C246-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    const defs = manifest.params!;
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      const durations = refDurations(SEG);
      expect(values).toMatchObject(durations);
      const seconds = durations.inDuration + durations.hold + durations.outDuration;
      expect(seconds * 60).toBeCloseTo(204);
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
  });
  it('T-TPL-C246-2 偏心圆幕、白字着色、硬切和后句缩放各自对帧', () => {
    expect(sample(8).radius).toBeCloseTo(110.6);
    expect(sample(21).tint).toBe(0);
    expect(sample(38).radius).toBeCloseTo(371.4);
    expect(sample(39).radius).toBe(375);
    expect(sample(46).tint).toBe(1);
    expect(sample(52)).toMatchObject({ width: 516, second: false });
    expect(sample(62)).toMatchObject({ width: 484, second: false });
    expect(sample(63)).toMatchObject({ width: 431, second: true, echo: 0 });
    expect(sample(64).width).toBe(416);
    expect(sample(62.8, 63).second).toBe(true);
    expect(sample(100)).toEqual(sample(150));
    expect(sample(169).radius).toBeLessThan(sample(168).radius);
    expect(sample(192)).toMatchObject({ width: 118, radius: 181.4 });
    expect(sample(200).width).toBe(0);
    expect(sample(200).radius).toBeCloseTo(3.2, 10);
    expect(sample(201).radius).toBe(0);
  });
  it('T-TPL-C246-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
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
  it('T-TPL-C246-4 字距和空格独立收放，两句实际字宽与圆幕开关', () => {
    const opening = spacing(false, 514, 37.6);
    expect(60 * opening.pixel + 10 * opening.gap + 2 * opening.space).toBeCloseTo(514);
    const hold = spacing(true, 295, 31);
    expect(44 * hold.pixel + 9 * hold.gap + 2 * hold.space).toBeCloseTo(295);
    expect(hold.gap).toBeCloseTo(156 / 23, 10);
    const left = sample(107).x - 295 / 2;
    expect(Math.round(left + 4 * hold.pixel + hold.gap + hold.space)).toBe(214);
    expect(fitLine(0, 516)).toBe(1);
    expect(fitLine(1032, 516)).toBe(.5);
    expect(defaultParams(manifest.params!, { locale: 'en' })).toMatchObject({
      first: 'IN THIS VIDEO', second: 'I WILL BE...', solidBackdrop: true,
      font: { family: 'minecraft:default', bold: true }, secondFont: { bold: true },
    });
    expect(manifest.presets![1]!.params).toEqual({ fromColor: '#DA9867', toColor: '#F0D898' });
  });
  it('T-TPL-C246-5 渐变端点按显示色分量输入，仅在插值完成后线性化', () => {
    expect(srgbChannels('#FD00E8')).toEqual([253 / 255, 0, 232 / 255]);
    expect(srgbChannels('#3C00FC')).toEqual([60 / 255, 0, 252 / 255]);
    expect(srgbChannels('#657599')).toEqual([101 / 255, 117 / 255, 153 / 255]);
    expect(srgbChannels('#808080')).toEqual([128 / 255, 128 / 255, 128 / 255]);
  });

  it('T-TPL-C246-6 放大时收紧笔画，硬切后单独校准基线与渐变', () => {
    expect(faceMetrics(16, false).inset).toBeCloseTo(1.1);
    expect(faceMetrics(21, false).inset).toBeGreaterThan(faceMetrics(41, false).inset);
    expect(sample(22).echo).toBeLessThan(.024);
    expect(faceMetrics(63, true).coolShift).toBe(0);
    expect(faceMetrics(107, true).coolShift).toBe(10);
    expect(sample(107).y).toBeCloseTo(176.528, 3);
    expect(sample(107).x).toBeCloseTo(317.0205, 4);
    expect(sample(107).y + sample(107).height / 2).toBeLessThan(192.1);
    expect(sample(200).radius).toBeGreaterThan(0);
    expect(sample(201).radius).toBe(0);
  });
});
