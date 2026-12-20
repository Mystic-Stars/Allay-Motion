// C207 物件挂牌 allay.builtin.inventory-nameplate 的验收测试（docs/templates/inventory-nameplate.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的节奏。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { towerGrid } from '../../packages/templates/inventory-nameplate/src/tower';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, dropAt, OVERSHOOT, scaleAt, TAG_FONT_PX, TAG_TOP, TOWER_HEIGHT, TOWER_Y } from '../../packages/templates/inventory-nameplate/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/inventory-nameplate/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const scale = (n: number) => scaleAt(n / 60, win, OVERSHOOT);

describe('T-TPL-C207 物件挂牌', () => {
  it('manifest 合法：默认参数能装载，名牌文字两种语言', () => {
    expect(manifest.id).toBe('allay.builtin.inventory-nameplate');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.label).toBe('Custom Text');
      expect(d.font).toMatchObject({ family: 'minecraft:default', shadow: true });
      expect(d.restoreTower).toBe(true);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C207-1 名牌和塔共用 123 帧，在屏幕中心回弹、停留和退场', () => {
    expect(frameCount(win.duration, 60)).toBe(123);
    expect(appearAt(win)).toBeCloseTo(4 / 60);
    expect([3, 4, 5, 14, 15, 16, 18, 20, 60, 94, 110, 117, 118, 119].map((n) => Number(scale(n).toFixed(3))))
      .toEqual([0, 0.009, 0.038, 1.055, 1.089, 1.087, 1.014, 1, 1, 1, 0.714, 0.061, 0.02, 0]);
    expect(scaleAt(15 / 60, win, 0)).toBe(1);
    expect(180 - TAG_TOP * scale(60) / 3).toBe(62);
    expect((60 + 0.2) * TAG_FONT_PX).toBeCloseTo(485.2, 1);
    expect(180 + (TOWER_HEIGHT / 2 - TOWER_Y) * scale(60) / 3).toBeCloseTo(276.33, 2);
    expect(scale(15)).toBeCloseTo(1.089, 8);
  });

  it('T-TPL-C207-2 两个预设：平原小屋只换结构，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'house']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).structure).toBe('minecraft:village/plains/houses/plains_small_house_1');
  });

  it('T-TPL-C207-3 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[0.242, 1.333, 0.367], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(scaleAt(0, w, 0.084)).toBe(0);
      expect(scaleAt(w.duration, w, 0.084)).toBe(0);
    }
  });

  it('T-TPL-C207-4 塔身保留切角、四根立柱、朝向正确的梯井、四盏吊灯和通透交梁', () => {
    const grid = towerGrid();
    expect(grid.palette[0]).toBe('minecraft:air');
    expect(grid.size).toEqual([11, 20, 11]);
    const state = (x: number, y: number, z: number) => grid.palette[grid.blocks[(y * 11 + z + 5) * 11 + x + 5]!]!;
    expect(state(4, 0, 4)).toBe('minecraft:air');
    expect(state(4, 0, 2)).toBe('minecraft:deepslate_tiles');
    expect(state(3, 11, 2)).toContain('ladder[facing=east');
    expect(state(-3, 11, 2)).toContain('ladder[facing=west');
    expect(state(2, 11, -3)).toContain('ladder[facing=north');
    expect(state(2, 11, 3)).toContain('ladder[facing=south');
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        expect(state(3 * x, 4, 3 * z)).toContain('polished_basalt[axis=y]');
        expect(state(2 * x, 17, 2 * z)).toContain('soul_lantern[hanging=true');
        expect(state(2 * x, 18, 2 * z)).toBe('minecraft:deepslate_tiles');
      }
    }
    expect(state(0, 19, 0)).toBe('minecraft:air');
    expect(state(2, 19, 0)).toBe('minecraft:deepslate_tiles');
    expect(state(0, 19, -2)).toBe('minecraft:deepslate_tiles');
    expect(towerGrid()).toEqual(grid);
  });
});

it('T-TPL-C207-5 塔基、挑台和屋檐分级挑出，挂牌与塔楼同步回位', () => {
  const { blocks, palette } = towerGrid();
  const state = (x: number, y: number, z: number) => palette[blocks[(y * 11 + z + 5) * 11 + x + 5]!]!;
  for (const sign of [-1, 1]) {
    expect(state(5 * sign, 0, -3 * sign)).toContain('slab[type=top');
    expect(state(5 * sign, 1, 0)).toBe('minecraft:deepslate_tiles');
    expect(state(5 * sign, 1, -4 * sign)).toBe('minecraft:air');
    expect(state(4 * sign, 7, -3 * sign)).toBe('minecraft:deepslate_bricks');
    expect(state(4 * sign, 11, -3 * sign)).toContain('tile_wall');
    expect(state(3 * sign, 11, 3 * sign)).toBe('minecraft:air');
    expect(state(5 * sign, 17, -4 * sign)).toBe('minecraft:deepslate_tiles');
  }
  expect(dropAt(7 / 60, win)).toBeCloseTo(4);
  expect(dropAt(60 / 60, win)).toBe(0);
  expect(dropAt(113 / 60, win)).toBeCloseTo(-1);
  expect(dropAt(7 / 60, win)).toBeCloseTo(4);
});
