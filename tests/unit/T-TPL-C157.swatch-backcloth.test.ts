import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, boardPose, boardVisible, exposureBand } from '../../packages/templates/swatch-backcloth/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/swatch-backcloth/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C157 布景换幕', () => {
  it('T-TPL-C157-3 默认木板无缝，双片预设不改变纹理周期', () => {
    const p = defaultParams(defs, { locale: 'zh-CN' });
    expect(p).toMatchObject({ seam: 0, offset: 28 });
    expect({ ...p, ...manifest.presets![1]!.params }).toMatchObject({ seam: 4, offset: 16, tile: p.tile });
  });
  it('T-TPL-C157-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({ seam: 4, offset: 16 });
  });
  it('T-TPL-C157-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('第 20 帧木板两端高差约 33，第 57 帧回正，之后缩小', () => {
    expect(boardPose(20, 28).edge).toBeCloseTo(69.4);
    expect(boardPose(20, 28).slope * 640).toBeCloseTo(33.5, 0);
    expect(boardPose(33, 28).grainY).toBeCloseTo(-40.9);
    expect(boardPose(34, 28).slope).toBeGreaterThan(0);
    expect(boardPose(35, 28).slope).toBeLessThan(0);
    expect(boardPose(46, 28).grainY).toBeCloseTo(-12.1);
    for (const f of [45, 47]) expect(boardPose(f, 28).grainY).toBeGreaterThan(boardPose(46, 28).grainY);
    expect(boardPose(57, 28).slope).toBe(0);
    expect(boardPose(58, 28).zoom).toBeGreaterThan(boardPose(110, 28).zoom);
    expect(boardPose(333, 28).right).toBe(350.5);
    expect(boardPose(336, 28).right).toBe(0);
  });
  it('浅斜边用水平交点定位，倾角为零时不额外移动木板', () => {
    for (const [f,correction] of [[6,.47],[7,.42],[8,.42],[9,.21],[10,.105],[11,.21]] as const) {
      const p=boardPose(f,28), flat=boardPose(f,0);
      expect(p.edge-flat.edge).toBeCloseTo(correction);
      expect(p.grainY).toBe(flat.grainY);
      expect(flat.slope).toBe(0);
    }
  });
  it('T-TPL-C157-5 单次采样和满幕段不扩边，标准曝光的八个采样区间相接', () => {
    expect(exposureBand(180.1, 180, 1)).toBeNull();
    for (const f of [27, 33, 330, 331, 332, 333, 334, 335]) {
      expect(exposureBand(f, f, 1)).toBeNull();
      for (const step of [.35, 1, 1.5]) {
        const bands = Array.from({ length: 8 }, (_, i) => exposureBand(f + (i - 3.5) * step / 16, f, step)!);
        if (f >= 330) bands.reverse();
        expect(bands[0]!.low).toBeCloseTo(bands[0]!.start);
        expect(bands[7]!.high).toBeCloseTo(bands[7]!.end);
        for (let i = 1; i < bands.length; i++) {
          expect(bands[i]!.low).toBeCloseTo(bands[i - 1]!.high);
          expect(bands[i]!.low).toBeLessThan(bands[i]!.high);
        }
      }
    }
    expect(exposureBand(335.03125, 335, 1)).toMatchObject({ low: 59.6, high: 65.8, start: 46, end: 107 });
  });
  it('高速滑出时裁边和板缝分别向左移动，不在帧间倒退', () => {
    for (let f=326;f<=335.75;f+=.0625) {
      const a=boardPose(f,28), b=boardPose(f-.0625,28);
      expect(a.right).toBeLessThan(b.right);
      expect(a.grainRight).toBeLessThan(b.grainRight);
    }
    expect(boardPose(333,28).grainRight).toBeCloseTo(353.6);
    expect(boardPose(334,28).grainRight).toBeCloseTo(209.5);
    expect(boardPose(335,28).right).toBe(64);
  });
});

it('T-TPL-C157-6 按解码序号保留完整 363 帧、剪辑点和首尾空场', () => {
  const d = refDurations(SEG);
  const win = transitionWindows(60, d.inDuration, d.hold, d.outDuration, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
  expect(win.duration * 60).toBeCloseTo(362, 9);
  expect(win.cutTime * 60).toBeCloseTo(180, 9);
  for (let n = 0; n <= 362; n++) {
    const f = refFrameAt(n / 60, win, SEG);
    expect(f).toBeCloseTo(n, 9);
    expect(boardVisible(f)).toBe(n >= 5 && n <= 335);
  }
  expect(boardPose(5, 28).edge).toBeCloseTo(-15.08);
  for (const n of [25, 33, 330, 335]) {
    for (const drift of [-1e-12, 1e-12]) expect(exposureBand(n + .03125, n + drift, 1)?.slide).toBe(n >= 330);
  }
});
