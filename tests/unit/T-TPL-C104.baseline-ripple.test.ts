import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { letterAt, SEG, splitLine } from '../../packages/templates/baseline-ripple/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/baseline-ripple/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

describe('T-TPL-C104 基线轻浪', () => {
  it('T-TPL-C104-1 零振幅下所有字共享同一基线且没有角位移', () => {
    for (const f of [10, 15, 55, 310, 820, 850]) for (let i = 0; i < 11; i++) {
      const p = letterAt(f, i, 11, 0, 5);
      expect(Math.abs(p.y) + Math.abs(p.angle)).toBe(0);
    }
  });
  it('T-TPL-C104-2 空格占相位，组合重音和连字符表情各占一位', () => {
    expect(splitLine('风 é👩‍🔧A')).toEqual(['风', ' ', 'é', '👩‍🔧', 'A']);
    expect(splitLine('')).toEqual([]);
  });
  it('T-TPL-C104-3 两种语言的长波预设改变相位和振幅', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ amplitude: 12, wavelength: 9 });
      const sample = (f: number) => takes.slice(0, 2).map((p) => letterAt(f, 2, 5, Number(p.amplitude), Number(p.wavelength)));
      expect(sample(200)[0]?.angle).not.toBeCloseTo(sample(200)[1]!.angle, 4);
      expect(sample(866).map((v) => v.scale)).toEqual([0, 0]);
    }
  });
  it('T-TPL-C104-4 首尾字不同步，前后帧与倒拖保持相同姿态', () => {
    expect(win.duration * 60).toBeCloseTo(866);
    const pose = (f: number, i: number) => letterAt(refFrameAt(f / 60, win, SEG), i, 11, 7, 5);
    expect(pose(12, 0).scale).toBeCloseTo(32 / 57);
    expect(pose(12, 10).scale).toBe(0);
    expect(pose(12, 5).scale).toBeCloseTo(0);
    expect(pose(16, 5).scale).toBeCloseTo(16 / 50);
    expect(pose(18, 7).scale).toBeCloseTo(11 / 50);
    expect(pose(849, 7).scale).toBeCloseTo(11 / 50);
    expect(pose(30, 10).scale).toBeCloseTo(30 / 57);
    expect(pose(855, 0).scale).toBeCloseTo(32 / 57);
    const alt = overlayWindows(30, 0.5, 4, 1);
    for (const f of [19, 20, 21, 65, 174, 550, 20]) {
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
      expect(pose(f, 3).y).toBeCloseTo(letterAt(f, 3, 11, 7, 5).y);
    }
  });
});
