// 075 计数器 allay.builtin.counter 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/counter.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_CUES } from '../../packages/templates/_lib/src/cues';
import {
  BESIDE_GAP,
  clampValue,
  COUNT_RIGHT,
  COUNT_TOP,
  counterBox,
  counterPlan,
  DONE_POP,
  formatCount,
  MAX_VALUE,
  MIN_VALUE,
  popAt,
  popCurve,
  rollValue,
  stopValues,
  stringAdvance,
  TICK_POP,
  valueAt,
} from '../../packages/templates/counter/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/counter/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const items = JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/assets/data/items.json'), 'utf8')) as Record<string, unknown>;

describe('T-TPL-C075 计数器', () => {
  it('T-TPL-C075-1 manifest 合法，默认参数能装载，时间线四段，音效和物品是原版的', () => {
    expect(manifest.id).toBe('allay.builtin.counter');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'count', 'hold', 'outDuration']);
    expect(d.tickSound).toBe('minecraft:entity.experience_orb.pickup');
    expect(d.doneSound).toBe('minecraft:entity.player.levelup');
    expect((d.font as { family: string; shadow: boolean }).family).toBe('embedded:default');
    expect((d.font as { shadow: boolean }).shadow).toBe(true);
    // 参数范围和 layout.ts 的一致
    const from = defs.find((p) => p.key === 'from') as { min: number; max: number };
    expect([from.min, from.max]).toEqual([MIN_VALUE, MAX_VALUE]);
    // 任意合法组合下时长在 0.1–30 秒
    const range = (key: string) => defs.find((p) => p.key === key) as { min: number; max: number };
    const keys = ['inDuration', 'count', 'hold', 'outDuration'];
    expect(keys.reduce((s, k) => s + range(k).max, 0)).toBeLessThanOrEqual(30);
    expect(keys.reduce((s, k) => s + range(k).min, 0)).toBeGreaterThanOrEqual(0.1);
  });

  it('T-TPL-C075-2 每个自带预设都能载入：值经过清洗后不变，物品在物品目录里', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(3);
    expect(manifest.presets?.some((p) => p.key === 'force-unicode')).toBe(true);
    expect(items[defaultParams(defs, { locale: 'en' }).item as string]).toBeDefined();
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      expect(items[applied.item as string], `${preset.key}.item`).toBeDefined();
    }
  });

  it('T-TPL-C075-3 数字的写法：负号、千位分隔、夹在范围里', () => {
    expect(formatCount(0, false)).toBe('0');
    expect(formatCount(64, true)).toBe('64');
    expect(formatCount(12500, true)).toBe('12,500');
    expect(formatCount(1234567, true)).toBe('1,234,567');
    expect(formatCount(-1234, true)).toBe('-1,234');
    expect(formatCount(-1234, false)).toBe('-1234');
    expect(clampValue(1e12, 0)).toBe(MAX_VALUE);
    expect(clampValue(-1e12, 0)).toBe(MIN_VALUE);
    expect(clampValue(Number.NaN, 7)).toBe(7);
  });

  it('T-TPL-C075-4 停点等分；每段先停后滚，在段末到达；最后一次在计数阶段的末尾', () => {
    expect(stopValues(0, 64, 3)).toEqual([0, 16, 32, 48, 64]);
    expect(stopValues(64, 0, 0)).toEqual([64, 0]);
    expect(stopValues(0, 10, 2)).toEqual([0, 3, 7, 10]);
    const plan = counterPlan(0.4, 3.4, 0, 64, 3);
    expect(plan.beats.map((b) => b.value)).toEqual([16, 32, 48, 64]);
    expect(plan.beats.map((b) => b.final)).toEqual([false, false, false, true]);
    expect(plan.beats[3]!.at).toBe(3.4);
    expect(plan.beats[0]!.at).toBeCloseTo(1.15);
    // 段首停一会儿：数字还是上一个停点
    expect(valueAt(0.4, plan, 0)).toBe(0);
    expect(valueAt(0.5, plan, 0)).toBe(0);
    expect(valueAt(1.15, plan, 0)).toBe(16);
    expect(valueAt(1.2, plan, 0)).toBe(16);
    expect(valueAt(3.4, plan, 0)).toBe(64);
    expect(valueAt(10, plan, 0)).toBe(64);
    // 一路单调，不越过终点
    let last = -1;
    for (let t = 0; t <= 4; t += 1 / 60) {
      const v = valueAt(t, plan, 0);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(64);
      last = v;
    }
    // 倒着数
    const down = counterPlan(0, 2, 64, 0, 0);
    expect(valueAt(1.9, down, 64)).toBeGreaterThan(0);
    expect(valueAt(2, down, 64)).toBe(0);
    expect(rollValue(64, 0, 0.5)).toBeGreaterThan(0);
    expect(rollValue(64, 0, 0.5)).toBeLessThan(64);
  });

  it('T-TPL-C075-5 弹跳：两端为 0，峰值约为幅度；最后一次更大更长', () => {
    expect(popCurve(0)).toBe(0);
    expect(popCurve(1)).toBe(0);
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => popCurve(i / 100)));
    expect(peak).toBeGreaterThan(0.98);
    expect(peak).toBeLessThan(1.02);
    const plan = counterPlan(0, 3, 0, 64, 2);
    expect(popAt(plan.beats[0]!.at, plan.beats)).toBe(0);
    expect(popAt(plan.beats[0]!.at + TICK_POP.duration * 0.35, plan.beats)).toBeCloseTo(TICK_POP.amplitude, 1);
    expect(popAt(3 + DONE_POP.duration * 0.35, plan.beats)).toBeCloseTo(DONE_POP.amplitude, 1);
    expect(popAt(3 + DONE_POP.duration + 1e-9, plan.beats)).toBe(0);
    expect(DONE_POP.amplitude).toBeGreaterThan(TICK_POP.amplitude);
    // 中途停点多于 12 个时 tick 音要抽样（模板里用 sampleCues）
    expect(counterPlan(0, 5, 0, 100, 20).beats.filter((b) => !b.final).length).toBeGreaterThan(MAX_CUES);
  });

  it('T-TPL-C075-6 版式：物品数量右边在 x + 17、上边在 y + 9；放大的数字在图标右边 4 像素、竖直居中', () => {
    // “64”：两个 6 宽的数字（原版字体），带 1 像素阴影
    const slot = counterBox('slot', 12, 8, 1);
    expect(slot.iconX).toBe(0);
    expect(slot.textX).toBe(COUNT_RIGHT);
    expect(slot.textTop).toBe(COUNT_TOP);
    expect(slot.width).toBe(18);
    expect(slot.height).toBe(18);
    // 宽的数字往左伸出图标：图标右移，文字右边仍在图标的 x + 17
    const wide = counterBox('slot', 30, 8, 1);
    expect(wide.iconX).toBe(13);
    expect(wide.textX - wide.iconX).toBe(COUNT_RIGHT);
    const beside = counterBox('beside', 24, 16, 2);
    expect(beside.textX).toBe(16 + BESIDE_GAP);
    expect(beside.width).toBe(16 + BESIDE_GAP + 24 + 2);
    expect(beside.textTop + 8).toBe(beside.iconY + 8);
    expect(stringAdvance('1,234', { '1': 6, '2': 6, '3': 6, '4': 6, ',': 2 })).toBe(26);
    expect(stringAdvance('-5', { '5': 6 }, 6)).toBe(12);
  });
});
