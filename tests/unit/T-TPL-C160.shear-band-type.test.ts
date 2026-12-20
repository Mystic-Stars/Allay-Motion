import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { crop } from '../../packages/templates/shear-band-type/src/letters';
import { CUES, SEG, letterAt, lineWidth, sample } from '../../packages/templates/shear-band-type/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/shear-band-type/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;

describe('T-TPL-C160 错带字幕', () => {
  it('T-TPL-C160-1 双语默认值、两套预设与参考分段', () => {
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
  it('T-TPL-C160-2 参考片 45 关键事件', () => {
    expect(sample(2).visible).toBe(false);
    const starts = [3, 4, 6, 8, 12, 13, 15, 17];
    for (const [i, f] of starts.entries()) {
      expect(letterAt(f - 1, i, 8).height).toBe(0);
      expect(letterAt(f, i, 8).height).toBeGreaterThan(0);
    }
    expect(letterAt(13, 0, 8).height).toBe(55);
    expect(letterAt(24, 0, 8).shift).toBe(-6);
    expect(letterAt(140, 7, 8)).toEqual({ height: 49, shift: 0 });
    expect(sample(269).drop).toBe(43.5);
    expect(sample(281).drop).toBe(183);
    expect(sample(282).visible).toBe(false);
  });
  it('T-TPL-C160-5 287 帧包含空首尾，默认参考帧与读帧时钟一致', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    expect(win.duration * 60).toBeCloseTo(286);
    for (let i = 0; i <= 286; i++) expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i);
    expect(letterAt(24, 0, 1).shift).toBe(0);
  });
  it('T-TPL-C160-3 首尾曝光余量，变速后音画同帧，倒放复原', () => {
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
  it('T-TPL-C160-4 空行与长行遵守安全宽度', () => {
    expect(lineWidth(0, 326, 100)).toBe(0);
    expect(lineWidth(100, 326, 100)).toBe(326);
    expect(lineWidth(2000, 326, 100)).toBe(540);
  });
});

it('T-TPL-C160-6 一格字腔和斜笔开口在挤出前保留，空格没有网格', () => {
  const source = { width: 10, height: 12, data: new Uint8Array(120).fill(1) };
  for (let y = 2; y < 7; y++) source.data.fill(0, 10 * y + 4, 10 * y + 6);
  const face = crop(source, 'R');
  expect(face.filled(4, 4)).toBe(false);
  expect(face.filled(5, 4)).toBe(false);
  expect(face.filled(3, 4)).toBe(true);
  source.data.fill(0, 3, 7);
  for (const ch of ['Y', 'X']) {
    expect(crop(source, ch).filled(3, 0)).toBe(false);
    expect(crop(source, ch).filled(6, 0)).toBe(false);
  }
  expect(crop({ ...source, data: new Uint8Array(120) }).h).toBe(0);
});
it('T-TPL-C160-7 下坠时青色字面上边缘跟随整体运动', () => {
  for (const [f, top] of [[120, 158], [268, 196], [279, 296], [280, 316], [281, 339]] as const) {
    const state = sample(f);
    expect(Math.abs(207 + state.drop - 49 * state.stretch - top)).toBeLessThan(1);
  }
});
