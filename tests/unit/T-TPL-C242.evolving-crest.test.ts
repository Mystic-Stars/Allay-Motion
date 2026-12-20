// C242 等级徽记 allay.builtin.evolving-crest 的验收测试（docs/templates/evolving-crest.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的缩放、进度条、换数字和六边形的几何。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { digitStretch, segmentInk, hexBreaks, hexPoint, popScale, poseAt, SEG, shardAt } from '../../packages/templates/evolving-crest/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/evolving-crest/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 0.808, 7.35, 0.883);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win);

describe('T-TPL-C242 等级徽记', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.evolving-crest');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
  });

  it('T-TPL-C242-1 按参考片逐帧：第 24 帧过头到 1.32 倍，第 58–499 帧 1 倍，第 511 帧胀到 1.14 倍，第 551 帧缩没', () => {
    expect(pose(24).scale).toBeCloseTo(1.317, 3);
    for (const f of [58, 200, 499]) expect(pose(f).scale).toBeCloseTo(1, 3);
    expect(pose(511).scale).toBeCloseTo(1.143, 3);
    expect(pose(550.9).scale).toBeLessThan(0.02);
  });

  it('T-TPL-C242-2 进度条第 25 帧起走、第 170 帧约一半、第 318 帧满；旧数字第 334 帧前散完，新数字第 335 帧起一位位弹出', () => {
    expect(pose(25).fill).toBeCloseTo(0, 3);
    expect(pose(170).fill).toBeCloseTo(0.49, 3);
    expect(pose(318).fill).toBe(1);
    for (const h of [0, 0.5, 0.999]) {
      expect(shardAt(h, 300).on).toBe(true);
      expect(shardAt(h, 334).on).toBe(false);
    }
    expect(popScale(0, 334.9)).toBe(0);
    expect(popScale(0, 337)).toBeCloseTo(1.6, 3);
    expect(popScale(1, 336)).toBe(0);
    expect(popScale(3, 360)).toBe(1);
  });

  it('T-TPL-C242-3 六边形尖顶朝上、从顶点起顺时针；折线断点是经过的顶点', () => {
    const [x0, y0] = hexPoint(0, 100);
    expect(x0).toBeCloseTo(0, 9);
    expect(y0).toBeCloseTo(100 / Math.cos(Math.PI / 6), 9);
    // 顺时针（屏幕上往右下走）：第一个顶点在右上
    const [x1, y1] = hexPoint(1 / 6, 100);
    expect(x1).toBeCloseTo(100, 9);
    expect(y1).toBeGreaterThan(0);
    expect(hexBreaks(0)).toEqual([0]);
    expect(hexBreaks(0.4)).toEqual([0, 1 / 6, 2 / 6, 0.4]);
    expect(hexBreaks(1)).toHaveLength(7);
  });

  it('T-TPL-C242-4 预设没有未知键；首末全空（时长改变也成立）', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'next-level']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).toLevel).toBe(30);
    for (const [i, h, o] of [[0.808, 7.35, 0.883], [0.2, 1, 0.2], [3, 20, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w).visible).toBe(false);
      expect(poseAt(w.duration, w).visible).toBe(false);
    }
  });

  it('T-TPL-C242-5 按默认秒数直接取第 0–569 帧，空拍和漂移均未裁短', () => {
    const d = defaultParams(defs, { locale: 'en' });
    const w = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(Math.round(w.duration * 60) + 1).toBe(570);
    const frame = (i: number) => poseAt(i / 60, w);
    for (const i of [0, 8, 550, 551, 568, 569]) expect(frame(i).visible).toBe(false);
    for (const i of [9, 24, 170, 311, 335, 499, 549]) expect(frame(i).frame).toBeCloseTo(i, 8);
    expect(frame(70).x).toBeLessThan(-4);
    expect(frame(178).x).toBeCloseTo(5.85);
    expect(frame(338).y).toBeCloseTo(-15);
    expect(frame(169).fill).toBe(frame(170).fill);
    expect(frame(171).fill).toBeGreaterThan(frame(170).fill);
  });

  it('T-TPL-C242-6 开场按位拉伸，311 帧剥落，升级后第四位在 360 帧归位', () => {
    expect(digitStretch(0, 14, true)).toBe(0);
    expect(digitStretch(0, 15, true)).toBeGreaterThan(0);
    expect(digitStretch(3, 24, true)).toBe(0);
    expect(digitStretch(3, 25, true)).toBeGreaterThan(0);
    expect(shardAt(.75, 310).on).toBe(true);
    expect(shardAt(.75, 311).on).toBe(false);
    expect(digitStretch(0, 334, false)).toBe(0);
    expect(digitStretch(0, 335, false)).toBeGreaterThan(1);
    expect(digitStretch(3, 360, false)).toBe(1);
    expect(segmentInk(0, 3, 4)).toBe(false);
    expect(segmentInk(2, 3, 4)).toBe(true);
    expect(segmentInk(1, 0, 9)).toBe(false);
    expect(segmentInk(1, 0, 1)).toBe(true);
  });
});
