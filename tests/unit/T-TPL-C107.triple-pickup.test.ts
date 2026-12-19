import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { cueFrames, SEG, tokenPose, windows } from '../../packages/templates/triple-pickup/src/layout';

const manifest = (() => {
  const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/triple-pickup/manifest.json'), 'utf8')));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = windows(60, defaults);

const at = (slot: number, n: number, stagger = 5 / 60) => tokenPose(slot, refFrameAt(n / 60, win, SEG), stagger, 42);

describe('T-TPL-C107 三拍拾取', () => {
  it('双语参数、预设与含首末端点的帧数', () => {
    expect(manifest.id).toBe('allay.builtin.triple-pickup');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 36 / 60, hold: 140 / 60, outDuration: 49 / 60, stagger: 5 / 60, rowGap: 42 });
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        const params = { ...values, ...preset.params };
        expect(sanitizeParams(defs, params)).toEqual(params);
      }
    }
    expect(Array.from({ length: 3 }).map((_, i) => defaults[`item${i + 1}`])).toEqual(['minecraft:heart_of_the_sea','minecraft:heart_of_the_sea','minecraft:heart_of_the_sea']);
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(226);
    expect(win.duration).toBeCloseTo(225 / 60, 8);
  });

  it('T-TPL-C107-1 三件按原片先后出入场，零错拍合并提示音', () => {
    for (const [slot, first] of [2, 7, 16].entries()) {
      expect(at(slot, first - 1).diameter).toBe(0);
      expect(at(slot, first).diameter).toBeCloseTo(4.5);
      expect(at(slot, first + 8).diameter).toBeCloseTo(110);
      expect(at(slot, 2, 0).diameter).toBeCloseTo(4.5);
    }
    for (const [slot, last] of [195, 199, 207].entries()) {
      expect(at(slot, last).diameter).toBeCloseTo(2.4);
      expect(at(slot, last + 1).diameter).toBe(0);
    }
    // 前一枚开始消失时，后两枚还处在不同的回缩阶段。
    expect(at(1, 195).diameter).toBeCloseTo(85.8, 5);
    expect(at(2, 197).diameter).toBeCloseTo(109.7333, 3);
    expect(at(1, 200).diameter).toBe(0);
    expect(at(2, 200).diameter).toBeCloseTo(109.3, 5);
    expect([...cueFrames(5 / 60)]).toEqual([5, 14, 190, 194, 201]);
    expect([...cueFrames(0)]).toEqual([5, 190]);
  });

  it('T-TPL-C107-2 第二拍只有两枚，中间在前，三枚方孔各自浮动', () => {
    expect([0, 1, 2].filter((i) => at(i, 12).diameter > 0)).toEqual([0, 1]);
    for (const [i, x, y] of [[0, 245.15, 175.01], [1, 318.1, 164.27], [2, 385.14, 167.07]] as const) {
      const pose = at(i, 60);
      expect(Math.abs(pose.x - x)).toBeLessThan(0.6);
      expect(Math.abs(pose.y - y)).toBeLessThan(0.6);
      expect(pose.diameter).toBeCloseTo(100);
      expect(pose.angle).toBeLessThan(0);
      expect(at(i, 150).angle).toBeGreaterThan(0);
    }
    expect(at(1, 100).z).toBeGreaterThan(at(0, 100).z);
    expect(at(1, 100).z).toBeGreaterThan(at(2, 100).z);
    expect(at(1, 100).y - at(1, 40).y).toBeGreaterThan(22);
    for (const [n, x, y] of [[95, 311.24, 180.81], [150, 321.87, 160.05]] as const) {
      expect(Math.abs(at(1, n).x - x)).toBeLessThan(0.6);
      expect(Math.abs(at(1, n).y - y)).toBeLessThan(0.6);
    }
    // 三个孔独立摆动，固定间距或整排共用相位都会改变左右两段距离。
    for (const [n, left, middle, right] of [
      [40, 251.75, 324.20, 391.06], [100, 240.13, 310.89, 375.69], [150, 252.21, 321.59, 383.18],
    ] as const) {
      for (const [i, x] of [left, middle, right].entries()) expect(at(i, n).x).toBeCloseTo(x, 2);
    }
  });

  it('T-TPL-C107-3 紧凑三拍提前末件，保留珍珠预设', () => {
    expect(manifest.presets?.find((p) => p.key === 'quick-trio')?.params).toEqual({ stagger: 0.04 });
    expect(manifest.presets?.find((p) => p.key === 'pearls')?.params.item1).toBe('minecraft:ender_pearl');
    expect(at(2, 10, 0.04).diameter).toBeGreaterThan(0);
    expect(at(2, 10).diameter).toBe(0);
  });

  it('T-TPL-C107-4 变时长和最大错拍仍保留透明端点，回取一致', () => {
    for (const n of [6, 7, 8, 15, 16, 17, 191, 192, 193, 206, 207, 208]) {
      const snapshot = at(2, n);
      at(2, 38);
      expect(at(2, n)).toEqual(snapshot);
    }
    for (const [inDuration, hold, outDuration] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = windows(24, { inDuration, hold, outDuration });
      for (const t of [0, w.duration]) {
        for (const i of [0, 1, 2]) expect(tokenPose(i, refFrameAt(t, w, SEG), 0.24, 42).diameter).toBe(0);
      }
    }
  });
});
