import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { PILE, pilePose, pileUnit } from '../../packages/templates/loot-pile/src/layout';

const result = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/loot-pile/manifest.json'), 'utf8')));
if (!result.ok) throw new Error(JSON.stringify(result));
const manifest = result.manifest;
const defs = manifest.params ?? [];
const params = defaultParams(defs, { locale: 'zh-CN' });
const win = overlayWindows(60, Number(params.inDuration), Number(params.hold), Number(params.outDuration));

const pose = (i: number, f: number) => pilePose(i, f / 60, win);

describe('T-TPL-C208 拾物垒堆', () => {
  it('清单、双语参数、预设和含首尾的实际帧数', () => {
    expect(manifest.id).toBe('allay.builtin.loot-pile');
    expect(manifest.category).toBe('overlay');
    expect(params).toMatchObject({ inDuration: 85 / 60, hold: 189 / 60, outDuration: 34 / 60 });
    expect(frameCount(win.duration, 60)).toBe(309);
    for (const locale of ['zh-CN', 'en'] as const) {
      const defaults = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, defaults)).toEqual(defaults);
      for (const preset of manifest.presets ?? []) {
        const selected = { ...defaults, ...preset.params };
        expect(sanitizeParams(defs, selected)).toEqual(selected);
      }
    }
  });

  it('T-TPL-C208-1 五件按 13 帧间隔出现，各有支点和遮挡顺序', () => {
    for (const [i, start] of [2, 15, 28, 41, 54].entries()) {
      expect(pose(i, start - 1).scale).toBeCloseTo(0, 8);
      expect(pose(i, start).scale).toBeCloseTo(0.012, 6);
      expect(pose(i, start + 1).scale).toBeCloseTo(0.032, 6);
      expect(pose(i, start + 5).scale).toBeCloseTo(0.516);
      expect(pose(i, start + 6).scale).toBeCloseTo(0.812);
      expect(pose(i, start + 13).scale).toBeCloseTo(1.102);
      expect(pose(i, 150).scale).toBe(1);
    }
    expect(PILE.map((p) => p.order)).toEqual([5, 4, 3, 1, 2]);
    expect(PILE.map((p) => p.tilt)).toEqual([0, -45, -55, -21.5, 218]);
    expect(pose(1, 150).x).toBeCloseTo(369.9);
    expect(pose(0, 150).y).toBeCloseTo(186.5);
    expect(pose(3, 42).x).toBeGreaterThan(pose(3, 150).x + 4);
    for (const [i, x, y] of [[0, 300.9, 186.5], [1, 369.9, 208.8], [2, 255, 234.4], [3, 244.2, 139.2], [4, 335.9, 120.6]] as const) {
      expect(pose(i, 150).x).toBeCloseTo(x, 5);
      expect(pose(i, 150).y).toBeCloseTo(y, 5);
    }
  });

  it('T-TPL-C208-2 停留、鼓起和分次收尾可以乱序回取', () => {
    const pile = PILE.map((_, i) => pose(i, 150));
    expect(pose(0, 287).scale).toBeCloseTo(1.1);
    // 五件退出前都各自鼓起一次，不能仅检查最先收起的瓶子。
    for (const [i, peak] of [287, 291, 289, 295, 293].entries()) {
      expect(pose(i, peak).scale).toBeCloseTo(1.1, 6);
      expect(pose(i, peak - 1).scale).toBeLessThan(pose(i, peak).scale);
      expect(pose(i, peak + 1).scale).toBeLessThan(pose(i, peak).scale);
    }
    expect(pose(0, 296).scale).toBeCloseTo(0.72);
    expect(pose(1, 296).scale).toBeCloseTo(1.012, 3);
    expect(pose(3, 296).scale).toBeGreaterThan(1.09);
    for (const [i, last] of [299, 303, 301, 307, 305].entries()) {
      expect(pose(i, last - 1).scale).toBeCloseTo(0.238);
      expect(pose(i, last).scale).toBeCloseTo(0.057);
      expect(pose(i, last + 1).scale).toBe(0);
      expect(pose(i, 250)).toEqual(pile[i]);
    }
  });

  it('T-TPL-C208-3 五个槽都能换，窄画幅完整容纳镐柄、剑尖与图腾', () => {
    expect(PILE.map((_, i) => params[`item${i + 1}`])).toEqual(PILE.map((p) => p.id));
    expect(manifest.presets?.[1]?.params).toMatchObject({ item2: 'minecraft:netherite_sword', item4: 'minecraft:netherite_pickaxe' });
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const unit = pileUnit(w, h, 1);
      expect(unit * 126).toBeLessThan(w / 2);
      expect(unit * 123).toBeLessThan(h / 2);
    }
  });

  it('T-TPL-C208-4 保留两端快门余量，末帧前一帧仍有镐尖', () => {
    for (const fps of [24, 30, 60]) {
      for (const d of [0.2, 3]) {
        const w = overlayWindows(fps, d, d, d);
        for (let i = 0; i < 5; i++) {
          for (const t of [0, 0.49 / fps, w.duration - 0.49 / fps, w.duration]) expect(pilePose(i, t, w).scale).toBe(0);
        }
      }
    }
  });
});
