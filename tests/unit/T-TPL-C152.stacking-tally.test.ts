import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { pickupFrames, poseAt, SEG, tallyAt } from '../../packages/templates/stacking-tally/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/stacking-tally/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const value = (n: number) => tallyAt(frame(n), Number(defaults.start), Number(defaults.pieces));

describe('T-TPL-C152 拾物累加', () => {
  it('T-TPL-C152-1 原片默认到 64，任务稿的四个苹果到 6', () => {
    // 原片 112 从第 10 帧的 0 开始，第 42、43 帧均为 32。
    const expected = [...Array.from({ length: 33 }, (_, i) => i), ...Array.from({ length: 33 }, (_, i) => i + 32)];
    expect(Array.from({ length: 66 }, (_, i) => value(i + 10))).toEqual(expected);
    expect(value(104)).toBe(64);
    expect(tallyAt(75, 2, 4)).toBe(6);
    expect(tallyAt(75, 99, 99)).toBe(198);
  });

  it('T-TPL-C152-2 少量拾取和声音同步，倒拖回事件前恢复原值', () => {
    expect(pickupFrames(4)).toEqual([19, 35, 51, 67]);
    for (const [i, f] of pickupFrames(4).entries()) {
      expect([f - 1, f, f + 1, 100, f - 1].map((n) => tallyAt(frame(n), 2, 4))).toEqual([2 + i, 3 + i, 3 + i, 6, 2 + i]);
    }
    expect(pickupFrames(64)).toEqual(expect.arrayContaining([9, 16, 21, 26, 31, 36, 41, 46, 51, 56, 61, 66, 72, 75, 106]));
  });

  it('T-TPL-C152-3 双语预设加载，中段和末值随拾取数量变化', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'two-catches', 'four-apples']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ start: 10, pieces: 2 });
      expect(takes[2]).toMatchObject({ item: 'minecraft:apple', start: 2, pieces: 4 });
      expect(takes.map((p) => [42, 75].map((f) => tallyAt(frame(f), Number(p.start), Number(p.pieces))))).toEqual([[32, 64], [11, 12], [4, 6]]);
    }
  });

  it('T-TPL-C152-4 六次收缩、漂移、提亮和换字均可跳时恢复', () => {
    for (const f of [19, 30, 39, 48, 56, 64]) {
      expect(poseAt(f).scale).toBeLessThan(Math.min(poseAt(f - 4).scale, poseAt(f + 4).scale));
    }
    expect(poseAt(32).y).toBeGreaterThan(poseAt(10).y);
    expect(poseAt(95).x).toBeLessThan(poseAt(32).x);
    expect(poseAt(59).light).toBeGreaterThan(poseAt(42).light);
    for (const f of [11, 20, 42, 43, 75].reverse()) {
      expect(value(f - 0.49)).toBe(value(f + 0.49));
      const changed = overlayWindows(30, 0.5, 3, 0.6);
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
    expect(win.duration * 60).toBeCloseTo(117);
    for (const n of [0, 109, 117]) expect(poseAt(frame(n)).scale).toBeCloseTo(0);
    expect(poseAt(frame(108)).scale).toBeGreaterThan(0);
  });
});
