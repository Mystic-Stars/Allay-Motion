import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, glyphPose, lineWidth, sample } from '../../packages/templates/ink-rise/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/ink-rise/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C247 渐墨跳字', () => {
  it('T-TPL-C247-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    const defs = manifest.params!;
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      const durations = refDurations(SEG);
      expect(values).toMatchObject(durations);
      const seconds = durations.inDuration + durations.hold + durations.outDuration;
      expect(SEG.outEnd).toBe(192);
      expect(seconds * 60).toBeCloseTo(193, 8);
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
  });
  it('T-TPL-C247-2 第 3 帧首字出现，空格占拍，末字在 45 帧到顶', () => {
    const pose = (f: number, i: number) => glyphPose(f, i, 11, 14);
    expect(pose(2, 0).alpha).toBe(0);
    expect(pose(3, 0).alpha).toBeCloseTo(.45);
    expect(pose(4, 0).scale).toBeGreaterThan(pose(3, 0).scale);
    expect(pose(23, 7).alpha).toBe(0);
    expect(pose(24, 7)).toEqual(pose(3, 0));
    expect(pose(32, 10).alpha).toBe(0);
    expect(pose(33, 10)).toEqual(pose(3, 0));
    const top = (f: number) => 195.8 + pose(f, 10).dy - 7 * 5.29 * pose(f, 10).scale;
    expect(Math.round(top(45))).toBe(145);
    expect(top(44)).toBeGreaterThan(top(45));
    expect(top(46)).toBeGreaterThan(top(45));
    expect(pose(191, 10)).toMatchObject({ scale: 1, alpha: 1, dy: 0, tint: 1 });
    expect(sample(43).shine).toBe(204);
    expect(sample(64).shine).toBe(320);
    expect(sample(71).shine).toBe(358);
    expect(sample(90).shine).toBe(461);
    expect(sample(108)).toEqual(sample(191));
  });
  it('T-TPL-C247-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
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
  it('T-TPL-C247-4 零抬升保留着色和扫光，长句适配安全宽度', () => {
    expect(lineWidth(0)).toBe(0);
    expect(lineWidth(69)).toBeCloseTo(365.01);
    expect(lineWidth(400)).toBe(510);
    expect(manifest.presets![1]!.params).toEqual({ lift: 0 });
    const flat = glyphPose(7, 0, 1, 0);
    expect(flat.dy).toBe(0);
    expect(flat.tint).toBeLessThan(glyphPose(12, 0, 1, 0).tint);
    expect(glyphPose(7, 0, 1, 14).dy).toBeGreaterThan(20);
    expect(defaultParams(manifest.params!, { locale: 'en' })).toMatchObject({
      line: 'Custom Text', font: { family: 'minecraft:default', bold: true },
      top: '#F1B808', bottom: '#EF9007', sound: null,
    });
  });

  it('T-TPL-C247-5 首字在第 3 帧曝光，末帧保留字面后再补一帧透明', () => {
    const d = refDurations(SEG);
    const w = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    expect(timeAtRef(192, w, SEG) * 60).toBeCloseTo(192, 8);
    expect(w.duration - timeAtRef(192, w, SEG)).toBeCloseTo(1 / 60, 10);
    for (const [index, first] of [[0, 3], [7, 24], [10, 33]] as const) {
      expect(glyphPose(first - .75, index, 11, 14).alpha).toBe(0);
      expect(glyphPose(first - .2, index, 11, 14).alpha).toBeGreaterThan(.43);
      expect(glyphPose(first, index, 11, 14).scale).toBeCloseTo(.2);
    }
    const end = glyphPose(192, 10, 11, 14);
    expect(end).toMatchObject({ alpha: 1, dy: 0, scale: 1 });
    expect(Math.round(195.8 - 7 * 5.29 * end.heightFactor)).toBe(158);
    expect(sample(192)).toEqual(sample(108));
  });
});
