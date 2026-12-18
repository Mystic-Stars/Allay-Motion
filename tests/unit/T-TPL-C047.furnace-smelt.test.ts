// 047 熔炼 allay.builtin.furnace-smelt 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/furnace-smelt.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  ARROW,
  arrowWidth,
  burnSprite,
  FLAME,
  flameRows,
  FUEL,
  fuelItems,
  fuelRemainder,
  furnaceState,
  INPUT,
  kindInfo,
  litSprite,
  OUTPUT,
  OUTPUT_BIG,
  panelDrop,
  panelTexture,
  planProcess,
  takeTime,
  titleX,
} from '../../packages/templates/furnace-smelt/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/furnace-smelt/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const items = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/items.json'), 'utf8')) as Record<string, unknown>;
const blocks = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/blocks.json'), 'utf8')) as Record<string, unknown>;

describe('T-TPL-C047 熔炼', () => {
  it('T-TPL-C047-1 manifest 合法，默认参数清洗后不变；默认文字是游戏里的原文，开箱有音效', () => {
    expect(manifest.id).toBe('allay.builtin.furnace-smelt');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    // 时间轴各段的上限加起来不超过 30 秒：任意合法组合的总时长都 ≤ 30
    const maxOf = (key: string): number => {
      const def = defs.find((d) => d.key === key);
      if (def?.type !== 'duration') throw new Error(`${key} 不是 duration`);
      return def.max;
    };
    expect((manifest.timeline?.segments ?? []).reduce((sum, seg) => sum + maxOf(seg.param), 0)).toBeLessThanOrEqual(30);
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const en = defaultParams(defs, { locale: 'en' });
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    expect([en.furnaceTitle, en.blastFurnaceTitle, en.smokerTitle, en.inventoryLabel]).toEqual(['Furnace', 'Blast Furnace', 'Smoker', 'Inventory']);
    expect([zh.furnaceTitle, zh.blastFurnaceTitle, zh.smokerTitle, zh.inventoryLabel]).toEqual(['熔炉', '高炉', '烟熏炉', '物品栏']);
    expect(en.sound).toBe('minecraft:block.furnace.fire_crackle');
    expect(en.takeSound).toBe('minecraft:entity.experience_orb.pickup');
    expect(en.labelFont).toMatchObject({ family: 'embedded:default', shadow: false });
  });

  it('T-TPL-C047-2 每个自带预设都能载入：值经过清洗后不变，物品都在目录里，总时长在 0.1–30 秒', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(3);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
        }
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
        for (const k of ['input', 'fuel', 'output']) {
          const id = applied[k] as string;
          expect(id in items || id in blocks, `${preset.key}.${k} = ${id}`).toBe(true);
        }
      }
    }
    expect(manifest.presets?.some((p) => (p.params.labelFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
    // 游戏原速的预设：一个物品 10 秒放得下
    const game = manifest.presets!.find((p) => p.key === 'game-speed')!;
    const applied = applyPreset(defs, game, { locale: 'en' });
    const win = overlayWindows(60, applied.inDuration as number, applied.hold as number, applied.outDuration as number);
    expect(planProcess(win.in.end, win.out.start, applied.cookTime as number, 1, 8, 4, 8).cook).toBe(10);
  });

  it('T-TPL-C047-3 版式：输入 (56, 17)、燃料 (56, 53)、产物 (116, 35)；火焰 14 × 14 在 (56, 36)，箭头 24 × 16 在 (79, 34)；标题居中', () => {
    expect([INPUT, FUEL, OUTPUT]).toEqual([
      [56, 17],
      [56, 53],
      [116, 35],
    ]);
    expect(OUTPUT_BIG).toEqual([112, 31, 26, 26]);
    expect(FLAME).toEqual({ x: 56, y: 36, w: 14, h: 14 });
    expect(ARROW).toEqual({ x: 79, y: 34, w: 24, h: 16 });
    expect(titleX(37)).toBe(69);
    expect(titleX(36)).toBe(70);
    expect(panelTexture('blastFurnace')).toBe('minecraft:gui/container/blast_furnace');
    expect(litSprite('smoker')).toBe('minecraft:gui/sprites/container/smoker/lit_progress');
    expect(burnSprite('furnace')).toBe('minecraft:gui/sprites/container/furnace/burn_progress');
    expect(kindInfo('furnace').cookTicks).toBe(200);
    expect(kindInfo('smoker').cookTicks).toBe(100);
    // 火焰：剩余比例 1 时 14 行，刚要灭时 1 行；箭头：进度 0 时 0、刚开始 1、满 24
    expect(flameRows(1)).toBe(14);
    expect(flameRows(0.001)).toBe(2);
    expect(flameRows(0)).toBe(1);
    expect(arrowWidth(0)).toBe(0);
    expect(arrowWidth(0.01)).toBe(1);
    expect(arrowWidth(1)).toBe(24);
    expect(panelDrop(0, 0)).toBe(12);
    expect(panelDrop(1, 0)).toBe(0);
    expect(panelDrop(1, 1)).toBe(12);
  });

  it('T-TPL-C047-4 燃料：煤 8 个、木板 1.5 个、岩浆桶 100 个（留下空桶），不认识的按煤', () => {
    expect(fuelItems('minecraft:coal')).toBe(8);
    expect(fuelItems('minecraft:oak_planks')).toBe(1.5);
    expect(fuelItems('minecraft:lava_bucket')).toBe(100);
    expect(fuelItems('minecraft:diamond')).toBe(8);
    expect(fuelRemainder('minecraft:lava_bucket')).toBe('minecraft:bucket');
    expect(fuelRemainder('minecraft:coal')).toBeNull();
  });

  it('T-TPL-C047-5 熔炼过程：点火、箭头、产物 +1、火焰按燃料变矮，木板烧完会续上；停留短时加快，燃料不够时少熔', () => {
    const win = overlayWindows(60, 0.2, 4.5, 0.2);
    const p = planProcess(win.in.end, win.out.start, 1.2, 3, 8, 4, 8);
    expect(p.start).toBeCloseTo(0.45);
    expect(p.cook).toBe(1.2);
    expect(p.loops).toBe(3);
    expect(p.fuelsUsed).toBe(1);
    expect(furnaceState(p.start - 0.01, p)).toEqual({ done: 0, cookProgress: 0, lit: false, litProgress: 0, fuelsTaken: 0 });
    const s0 = furnaceState(p.start, p);
    expect(s0).toMatchObject({ done: 0, lit: true, litProgress: 1, fuelsTaken: 1 });
    const mid = furnaceState(p.start + 0.6, p);
    expect(mid.cookProgress).toBeCloseTo(0.5);
    expect(mid.litProgress).toBeCloseTo(1 - 0.5 / 8);
    expect(furnaceState(p.start + 1.2 * 2 + 0.01, p).done).toBe(2);
    // 熔完了：箭头归零，火还在烧
    const end = furnaceState(p.start + 1.2 * 3 + 0.1, p);
    expect(end).toMatchObject({ done: 3, cookProgress: 0, lit: true });
    // 最后一个熔好不晚于退出前 0.5 秒；拿走不早于熔好
    expect(p.start + p.loops * p.cook).toBeLessThanOrEqual(win.out.start - 0.5 + 1e-9);
    expect(takeTime(win.out.start, 4.5, p.start + p.loops * p.cook)).toBeCloseTo(win.out.start - 0.35);

    // 木板：一个熔 1.5 个，4 个要 3 块；第 2 块在 e = 1.5 时放进去，火焰回到满格
    const planks = planProcess(0.2, 6, 1, 4, 16, 6, 1.5);
    expect(planks.fuelsUsed).toBe(3);
    expect(furnaceState(planks.start + 1.49, planks).fuelsTaken).toBe(1);
    expect(furnaceState(planks.start + 1.501, planks).fuelsTaken).toBe(2);
    expect(furnaceState(planks.start + 1.501, planks).litProgress).toBeCloseTo(1, 2);
    // 火在最后一块烧完时灭：3 × 1.5 = 4.5 个物品的时间
    expect(furnaceState(planks.start + 4.49, planks).lit).toBe(true);
    expect(furnaceState(planks.start + 4.501, planks).lit).toBe(false);

    // 停留短：加快
    const fast = planProcess(0.05, 1.05, 10, 4, 8, 4, 8);
    expect(fast.start + fast.loops * fast.cook).toBeLessThanOrEqual(1.05 - Math.min(0.5, 0.15) + 1e-9);
    // 输入少于 loops、燃料不够：少熔
    expect(planProcess(0.2, 5, 1, 5, 2, 4, 8).loops).toBe(2);
    expect(planProcess(0.2, 5, 1, 5, 8, 2, 1.5).loops).toBe(3);
    expect(planProcess(0.2, 5, 1, 5, 8, 1, 0.5).loops).toBe(0);
  });
});
