import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { cueFrames, digitInset, featherAt, poseAt, SEG, tallyAt } from '../../packages/templates/notched-tally/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/notched-tally/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

describe('T-TPL-C198 刻痕计数签', () => {
  it('T-TPL-C198-1 从 3 到 12 留两道余刻，每次满五提示', () => {
    expect(tallyAt(108, 3, 12)).toEqual({ value: 12, groups: 2, rest: 2 });
    expect(cueFrames(3, 12)).toEqual([7, 48, 88]);
    expect(cueFrames(18, 18)).toEqual([7, 47]);
    expect(tallyAt(108, 12, 3)).toEqual({ value: 3, groups: 0, rest: 3 });
  });
  it('T-TPL-C198-2 显隐刻痕不改变读数', () => {
    const take = (showNotches: boolean) => {
      const p = sanitizeParams(params, { ...defaults, showNotches, start: 3, end: 12 });
      expect(p.showNotches).toBe(showNotches);
      return Array.from({ length: 134 }, (_, f) => tallyAt(f, Number(p.start), Number(p.end)));
    };
    expect(take(true)).toEqual(take(false));
  });
  it('T-TPL-C198-3 参考片始终为加 18，另两组预设启用计数', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
      expect(takes[1]).toMatchObject({ start: 4, end: 10, showNotches: true });
      expect(takes.map((p) => [36, 72, 108].map((f) => tallyAt(f, Number(p.start), Number(p.end)).value))).toEqual([[18, 18, 18], [4, 7, 10], [3, 8, 12]]);
    }
  });
  it('T-TPL-C198-4 签条从物品背后露出，先淡出，回跳恢复遮挡与余刻', () => {
    expect(win.duration * 60).toBeCloseTo(133);
    expect([13, 14, 15].map((f) => poseAt(f).panelAlpha)).toEqual([0, 1, 1]);
    expect([14, 15, 16, 35, 60].map((f) => poseAt(f).right + 340)).toEqual([413, 449, 481, 582, 553]);
    expect(poseAt(128)).toMatchObject({ itemAlpha: 1, panelAlpha: 0.5 });
    expect(poseAt(133)).toMatchObject({ itemAlpha: 0, panelAlpha: 0 });
    expect([47, 48, 49, 108, 47].map((f) => tallyAt(f, 3, 12).rest)).toEqual([4, 0, 0, 2, 4]);
    const changed = overlayWindows(30, 0.3, 2, 0.4);
    for (const f of [14, 35, 47, 88, 123, 131]) expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
  });

  it('T-TPL-C198-5 羽毛独立左移，签条不跟着偏移，急速弹入和稳定段各用自己的柔化宽度', () => {
    const x = (f: number) => 320 + featherAt(f).x / 2;
    expect(x(1)).toBeCloseTo(317.03, 1);
    expect(x(14)).toBeCloseTo(293.66, 1);
    expect(x(60)).toBeCloseTo(243.2, 1);
    expect(320 + poseAt(60).right / 2).toBe(426.5);
    expect(featherAt(1).blur).toBeGreaterThan(featherAt(60).blur * 4);
    expect(featherAt(120)).toEqual(featherAt(60));
    expect(featherAt(60).xx * featherAt(60).yy - featherAt(60).xy * featherAt(60).yx).toBeGreaterThan(1);
    expect(digitInset(25)).toBe(2);
    expect(digitInset(60)).toBeCloseTo(-0.3, 5);
    expect(poseAt(132).itemAlpha).toBeGreaterThan(poseAt(132).panelAlpha);
  });
});
