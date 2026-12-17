// 046 合成 allay.builtin.crafting-recipe 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/crafting-recipe.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  beats,
  craftingRemainder,
  gridSlot,
  landScale,
  panelScale,
  parsePattern,
  placePanel,
  placementOrder,
  RESULT_BIG,
  RESULT_X,
  RESULT_Y,
  takeScale,
  TITLE_X,
  TITLE_Y,
} from '../../packages/templates/crafting-recipe/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/crafting-recipe/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const items = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/items.json'), 'utf8')) as Record<string, unknown>;
const blocks = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/blocks.json'), 'utf8')) as Record<string, unknown>;

describe('T-TPL-C046 合成', () => {
  it('T-TPL-C046-1 manifest 合法，默认参数清洗后不变；默认文字是游戏里的原文，开箱有音效', () => {
    expect(manifest.id).toBe('allay.builtin.crafting-recipe');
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
    expect([en.title, en.inventoryLabel]).toEqual(['Crafting', 'Inventory']);
    expect([zh.title, zh.inventoryLabel]).toEqual(['合成', '物品栏']);
    expect(en.placeSound).toBe('minecraft:ui.button.click');
    expect(en.takeSound).toBe('minecraft:entity.item.pickup');
    expect(en.labelFont).toMatchObject({ family: 'embedded:default', shadow: false });
    expect(en.countFont).toMatchObject({ family: 'embedded:default', shadow: true });
  });

  it('T-TPL-C046-2 每个自带预设都能载入：值经过清洗后不变，物品都在目录里，总时长在 0.1–30 秒', () => {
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
        for (const k of ['keyA', 'keyB', 'keyC', 'keyD', 'result']) {
          const id = applied[k] as string;
          expect(id in items || id in blocks, `${preset.key}.${k} = ${id}`).toBe(true);
        }
      }
    }
    expect(manifest.presets?.some((p) => (p.params.labelFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
    expect('minecraft:bucket' in items).toBe(true);
  });

  it('T-TPL-C046-3 配方的写法：3 × 3、A–D 是材料，别的是空格子；放的先后', () => {
    expect(parsePattern('AAA\n.B.\n.B.')).toEqual(['A', 'A', 'A', null, 'B', null, null, 'B', null]);
    expect(parsePattern('ab\n\nXdDC\nA')).toEqual(['A', 'B', null, null, null, null, null, 'D', 'D']);
    expect(parsePattern('')).toEqual(Array(9).fill(null));
    const cake = parsePattern('AAA\nBCB\nDDD');
    expect(placementOrder(cake, 'byMaterial')).toEqual([0, 1, 2, 3, 5, 4, 6, 7, 8]);
    expect(placementOrder(cake, 'bySlot')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(placementOrder(parsePattern('ABA\nBAB\nABA'), 'byMaterial')).toEqual([0, 2, 4, 6, 8, 1, 3, 5, 7]);
    expect(craftingRemainder('minecraft:milk_bucket')).toBe('minecraft:bucket');
    expect(craftingRemainder('minecraft:sugar')).toBeNull();
  });

  it('T-TPL-C046-4 版式：九宫格从 (30, 17) 起、格距 18，结果格 (124, 35)，标题 (29, 6)；三种画幅都放得下', () => {
    expect(gridSlot(0)).toEqual([30, 17]);
    expect(gridSlot(4)).toEqual([48, 35]);
    expect(gridSlot(8)).toEqual([66, 53]);
    expect([RESULT_X, RESULT_Y]).toEqual([124, 35]);
    // 大格比物品四周各大 4
    expect(RESULT_BIG).toEqual([RESULT_X - 4, RESULT_Y - 4, 26, 26]);
    expect([TITLE_X, TITLE_Y]).toEqual([29, 6]);
    for (const stage of [
      { width: 1920, height: 1080 },
      { width: 1080, height: 1920 },
      { width: 1080, height: 1080 },
    ]) {
      for (const anchor of ['center', 'topLeft', 'bottomRight'] as const) {
        const p = placePanel(stage, 8, anchor, 10);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect((p.x + 176) * p.unit).toBeLessThanOrEqual(stage.width + 1e-6 + p.unit);
        expect((p.y + 166) * p.unit).toBeLessThanOrEqual(stage.height + 1e-6 + p.unit);
      }
    }
    // 默认 5 在 16:9 下不缩
    expect(placePanel({ width: 1920, height: 1080 }, 5, 'center', 10).unit).toBe(5);
  });

  it('T-TPL-C046-5 节拍：进入后开始放，最后一个落下时出成品，成品留够时间再拿走；停留很短时也不越过退出', () => {
    const win = overlayWindows(60, 0.2, 3.5, 0.2);
    const b = beats(win.in.end, win.out.start, 5, 0.15, true);
    expect(b.place[0]).toBeCloseTo(0.5);
    expect(b.place[4]! - b.place[0]!).toBeCloseTo(0.6);
    expect(b.resultAt).toBe(b.place[4]);
    expect(b.takeAt).toBeCloseTo(win.out.start - 0.45);
    expect(b.hoverResultAt).toBeCloseTo(b.takeAt! - 0.25);
    expect(beats(win.in.end, win.out.start, 5, 0.15, false).takeAt).toBeNull();
    for (const hold of [0.5, 1, 2]) {
      const w = overlayWindows(30, 0.05, hold, 0.05);
      const s = beats(w.in.end, w.out.start, 9, 1, true);
      expect(s.place[0]!).toBeGreaterThanOrEqual(w.in.end);
      expect(s.takeAt! - s.resultAt).toBeGreaterThanOrEqual(Math.min(0.8, hold * 0.3) - 1e-9);
      expect(s.takeAt!).toBeLessThanOrEqual(w.out.start);
    }
    // 落位：落下前不画，落下时 1.25 倍，0.1 秒后 1 倍；拿走后 0.12 秒缩没
    expect(landScale(0.99, 1)).toBe(0);
    expect(landScale(1, 1)).toBeCloseTo(1.25);
    expect(landScale(1.2, 1)).toBe(1);
    expect(takeScale(2, null)).toBe(1);
    expect(takeScale(2.2, 2)).toBe(0);
    // 面板：从 0.92 放大到 1，退出缩回 0.92
    expect(panelScale(0, 0)).toBeCloseTo(0.92);
    expect(panelScale(1, 0)).toBe(1);
    expect(panelScale(1, 1)).toBeCloseTo(0.92);
  });
});
