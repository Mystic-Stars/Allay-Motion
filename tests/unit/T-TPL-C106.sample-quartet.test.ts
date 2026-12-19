import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { armorPose, delayAt, glintAt, SEG, windows } from '../../packages/templates/sample-quartet/src/layout';

const manifest = (() => {
  const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/sample-quartet/manifest.json'), 'utf8')));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = windows(60, defaults);

const at = (n: number, diagonal = false) => [0, 1, 2, 3].map((i) => armorPose(i, refFrameAt(n / 60, win, SEG), 52, diagonal));

describe('T-TPL-C106 四角样品', () => {
  it('双语参数、预设与含首末端点的帧数', () => {
    expect(manifest.id).toBe('allay.builtin.sample-quartet');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 17 / 60, hold: 78 / 60, outDuration: 17 / 60, pitch: 52, diagonalFirst: false });
    expect(win.in.start * 60).toBeCloseTo(0.5, 8);
    expect(win.out.end * 60).toBeCloseTo(111.5, 8);
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        const params = { ...values, ...preset.params };
        expect(sanitizeParams(defs, params)).toEqual(params);
      }
    }
    expect(Array.from({ length: 4 }).map((_, i) => defaults[`item${i + 1}`])).toEqual(['minecraft:netherite_helmet','minecraft:netherite_chestplate','minecraft:netherite_leggings','minecraft:netherite_boots']);
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(113);
    expect(win.duration).toBeCloseTo(112 / 60, 8);
  });

  it('T-TPL-C106-1 逐行出现和退出，保留第 1 帧的头盔和第 111 帧的靴子', () => {
    for (const [slot, first] of [1, 4, 6, 9].entries()) {
      expect(at(first - 1)[slot]!.scale).toBe(0);
      expect(at(first)[slot]!.scale).toBeCloseTo(0.221);
      expect(at(first + 4)[slot]!.scale).toBeCloseTo(1.102);
      expect(at(first + 8)[slot]!.scale).toBeCloseTo(1);
      expect(at(first + 102)[slot]!.scale).toBeCloseTo(0.35);
    }
    expect(at(104)[0]!.scale).toBeCloseTo(0.087);
    expect(at(105)[0]!.scale).toBe(0);
    expect(at(111)[3]!.scale).toBeCloseTo(0.35);
    expect(at(112).every((pose) => pose.scale === 0)).toBe(true);
    for (const [slot, last] of [104, 107, 109, 111].entries()) {
      expect(at(last)[slot]!.scale).toBeCloseTo(slot === 3 ? 0.35 : 0.087, 6);
      expect(at(last + 1)[slot]!.scale).toBe(0);
    }
    for (const f of [0.5, 111.5]) expect(at(f).map(p => p.scale)).toEqual([0, 0, 0, 0]);
    expect([0, 1, 2, 3].map((i) => delayAt(i, false) + 98)).toEqual([98, 101, 103, 106]);
  });

  it('T-TPL-C106-2 读帧两列间距 96.8、两行间距 90.9，光带独立错峰', () => {
    const poses = at(60);
    expect(poses.map((p) => p.scale)).toEqual([1, 1, 1, 1]);
    for (const [i, x, y] of [[0, 268.1, 128.8], [1, 364.9, 128.8], [2, 268.1, 219.7], [3, 364.9, 219.7]] as const) {
      expect(poses[i]!.x).toBeCloseTo(x, 6);
      expect(poses[i]!.y).toBeCloseTo(y, 6);
    }
    expect(poses[1]!.x - poses[0]!.x).toBeCloseTo(96.8);
    expect(poses[2]!.y - poses[0]!.y).toBeCloseTo(90.9);
    expect(poses[0]!.x).toBe(poses[2]!.x);
    expect(poses[2]!.y).toBe(poses[3]!.y);
    expect(glintAt(49, 0, 0)).toBeGreaterThan(0.97);
    expect(glintAt(90, 0, 0)).toBeLessThan(0.43);
    expect(glintAt(30, -3, 0)).toBeGreaterThan(glintAt(30, 4, 0));
  });

  it('T-TPL-C106-3 对角选项先出两件，逐行预设加大间距', () => {
    expect(at(4, true).map((p) => p.scale > 0)).toEqual([true, false, false, true]);
    expect(manifest.presets?.find((p) => p.key === 'row-quartet')?.params).toEqual({ pitch: 68, diagonalFirst: false });
    expect(armorPose(1, 60, 68, false).x).toBeGreaterThan(at(60)[1]!.x);
  });

  it('T-TPL-C106-4 变时长、低帧率与非顺序回取', () => {
    for (const n of [4, 5, 6, 98, 99, 100, 110, 111, 112]) {
      const old = at(n);
      at(45);
      expect(at(n)).toEqual(old);
    }
    for (const [inDuration, hold, outDuration] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = windows(24, { inDuration, hold, outDuration });
      for (const t of [0, w.duration]) {
        for (const i of [0, 1, 2, 3]) expect(armorPose(i, refFrameAt(t, w, SEG), 52, false).scale).toBe(0);
      }
    }
  });
});
