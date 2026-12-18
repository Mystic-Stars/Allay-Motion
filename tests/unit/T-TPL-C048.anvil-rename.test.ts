// 048 铁砧改名 allay.builtin.anvil-rename 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/anvil-rename.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  bounceOut,
  charsOf,
  costBack,
  costX,
  cursorOn,
  ERROR,
  FIELD,
  formatCost,
  INPUT1,
  INPUT2,
  MAX_NAME,
  OUTPUT,
  panelOffset,
  plan,
  stateIndex,
  TEXT_X,
  TEXT_Y,
  TITLE_X,
  TITLE_Y,
  visibleStart,
} from '../../packages/templates/anvil-rename/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/anvil-rename/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const items = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/items.json'), 'utf8')) as Record<string, unknown>;
const blocks = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/blocks.json'), 'utf8')) as Record<string, unknown>;

describe('T-TPL-C048 铁砧改名', () => {
  it('T-TPL-C048-1 manifest 合法，默认参数清洗后不变；默认文字是游戏里的原文，开箱有拿走的音效、打字默认无声', () => {
    expect(manifest.id).toBe('allay.builtin.anvil-rename');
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
    expect([en.title, en.inventoryLabel, en.costLabel, en.expensiveLabel, en.originalName]).toEqual(['Repair & Name', 'Inventory', 'Enchantment Cost: %1$s', 'Too Expensive!', 'Diamond Sword']);
    expect([zh.title, zh.inventoryLabel, zh.costLabel, zh.expensiveLabel, zh.originalName]).toEqual(['修复和命名', '物品栏', '附魔花费：%1$s', '过于昂贵！', '钻石剑']);
    expect(en.takeSound).toBe('minecraft:block.anvil.use');
    expect(en.typeSound).toBeNull();
    expect(en.labelFont).toMatchObject({ family: 'embedded:default', shadow: false });
    expect(en.nameFont).toMatchObject({ family: 'embedded:default', shadow: true });
  });

  it('T-TPL-C048-2 每个自带预设都能载入：值经过清洗后不变，物品都在目录里，总时长在 0.1–30 秒', () => {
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
        for (const k of ['item', 'secondItem']) {
          const id = applied[k] as string;
          expect(id in items || id in blocks, `${preset.key}.${k} = ${id}`).toBe(true);
        }
      }
    }
    expect(manifest.presets?.some((p) => (p.params.nameFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C048-3 版式：输入 (27, 47)、(76, 47)，产物 (134, 47)；输入框 110 × 16 在 (59, 20)，字在 (62, 24)；花费右对齐在 y = 69', () => {
    expect([INPUT1, INPUT2, OUTPUT]).toEqual([
      [27, 47],
      [76, 47],
      [134, 47],
    ]);
    expect(FIELD).toEqual({ x: 59, y: 20, w: 110, h: 16 });
    expect([TEXT_X, TEXT_Y]).toEqual([62, 24]);
    expect([TITLE_X, TITLE_Y]).toEqual([60, 6]);
    expect(ERROR).toEqual({ x: 99, y: 45, w: 28, h: 21 });
    // 宽 60 的花费文字：x = 176 − 8 − 60 − 2 = 106，底从 (104, 67) 到 (168, 79)
    expect(costX(60)).toBe(106);
    expect(costBack(60)).toEqual([104, 67, 64, 12]);
    expect(formatCost('Enchantment Cost: %1$s', 7)).toBe('Enchantment Cost: 7');
    expect(formatCost('附魔花费：%1$s', 39)).toBe('附魔花费：39');
    // 按字符切开（中文、补充平面的字都算一个），最多 50 个
    expect(charsOf('传说之剑')).toHaveLength(4);
    expect(charsOf('𝔸b')).toEqual(['𝔸', 'b']);
    expect(charsOf('x'.repeat(80))).toHaveLength(MAX_NAME);
    // 放不下 103 宽时只显示结尾
    expect(visibleStart([6, 6, 6])).toBe(0);
    expect(visibleStart(Array(20).fill(6))).toBe(3);
  });

  it('T-TPL-C048-4 打字节拍：放物品、删原名（快一倍）、停一下、打新名字；放不下时加快，打完离拿走至少 0.6 秒', () => {
    const win = overlayWindows(60, 0.25, 4, 0.2);
    const original = charsOf('Diamond Sword');
    const name = charsOf('Legendary Blade');
    const p = plan(win.in.end, win.out.start, original, name, 10, { second: false, take: true });
    expect(p.placeAt).toBeCloseTo(0.5);
    expect(p.secondAt).toBeNull();
    expect(p.takeAt).toBeCloseTo(win.out.start - 0.5);
    expect(p.states).toHaveLength(1 + 13 + 15);
    expect(p.states[0]).toEqual({ at: p.placeAt, text: 'Diamond Sword', typed: false });
    expect(p.states[1]!.text).toBe('Diamond Swor');
    expect(p.states[13]!.text).toBe('');
    expect(p.states.at(-1)!.text).toBe('Legendary Blade');
    expect(p.states.at(-1)!.at).toBeLessThanOrEqual(p.takeAt! - 0.6 + 1e-9);
    // 时刻单调
    for (let i = 1; i < p.states.length; i++) expect(p.states[i]!.at).toBeGreaterThanOrEqual(p.states[i - 1]!.at);
    expect(stateIndex(p.states, p.placeAt - 0.01)).toBe(-1);
    expect(stateIndex(p.states, p.placeAt)).toBe(0);
    // 停留短：加快
    const w = overlayWindows(30, 0.05, 1, 0.05);
    const fast = plan(w.in.end, w.out.start, charsOf('x'.repeat(50)), charsOf('y'.repeat(50)), 5, { second: true, take: true });
    expect(fast.secondAt!).toBeGreaterThan(fast.placeAt);
    expect(fast.states.at(-1)!.at).toBeLessThanOrEqual(fast.takeAt! - Math.min(0.6, 0.15) + 1e-9);
    expect(fast.takeAt!).toBeLessThanOrEqual(w.out.start);
    // 没有原名：直接打
    expect(plan(0.25, 4.25, [], charsOf('ab'), 10, { second: false, take: false }).states.map((s) => s.text)).toEqual(['', 'a', 'ab']);
  });

  it('T-TPL-C048-5 光标每 0.3 秒亮灭；进入从上面落下、弹跳，退出往上提', () => {
    expect(cursorOn(1, 1)).toBe(true);
    expect(cursorOn(1.29, 1)).toBe(true);
    expect(cursorOn(1.31, 1)).toBe(false);
    expect(cursorOn(1.61, 1)).toBe(true);
    expect(cursorOn(0.9, 1)).toBe(false);
    expect(bounceOut(0)).toBe(0);
    expect(bounceOut(1)).toBe(1);
    expect(bounceOut(0.5)).toBeCloseTo(0.765625);
    expect(panelOffset(0, 0)).toBe(-16);
    expect(panelOffset(1, 0)).toBeCloseTo(0);
    expect(panelOffset(1, 1)).toBe(-10);
  });
});
