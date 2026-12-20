import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, cycleAt, FLAME, positionAt, SEG, SLOTS, TITLE } from '../../packages/templates/furnace-cycle/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/furnace-cycle/manifest.json', import.meta.url), 'utf8')));
const sample = (f: number) => ({ ...cycleAt(f, Math.round(f)), ...positionAt(f) });

it('T-TPL-C187-1 完成前 99% 无成品，熄火复位后再切换，子帧不泄漏', () => {
  const almost = 34 + (119 - 34) * 0.99;
  expect(sample(almost).result).toBe(0);
  expect(sample(80)).toMatchObject({ arrow: 144, feed: 1, fuel: 1, result: 0 });
  expect(sample(117)).toMatchObject({ arrow: 256, feed: 1, result: 0 });
  // 排除最底一格灰影，核对彩色区域高度及在整幅画面中的上沿。
  for (const [f, height, top] of [[80, 66, 592], [100, 32, 628], [115, 6, 654], [116, 4, 656], [117, 4, 656]] as const) {
    const { flame, y } = sample(f);
    expect((flame - 1 / 14) * FLAME.height).toBeCloseTo(height);
    expect(Math.abs(FLAME.y + y + (1 - flame) * FLAME.height - top)).toBeLessThan(1);
  }
  for (const delta of [-0.49, 0, 0.49]) {
    expect((sample(117 + delta).flame - 1 / 14) * FLAME.height).toBeCloseTo(4);
  }
  for (const delta of [-0.49, 0, 0.49]) {
    expect(sample(118 + delta)).toMatchObject({ arrow: 0, flame: 0, feed: 1, fuel: 1, result: 0 });
    expect(sample(119 + delta).feed).toBe(0);
    expect(sample(119 + delta).result).toBeGreaterThan(0);
  }
  expect([119, 120, 125, 130, 220].map((f) => sample(f).result)).toEqual([0.27, 0.72, 1.07, 1, 1]);
});

it('T-TPL-C187-2 槽位按用户指定物品和数量演示，燃料与产物相互独立', () => {
  const p = sanitizeParams(manifest.params!, { feed: 'minecraft:stone', fuel: 'minecraft:snowball', result: 'minecraft:apple', resultCount: 7, fuelCount: 0 });
  expect(SLOTS.map((s) => [p[s.key], p[`${s.key}Count`]])).toEqual([['minecraft:stone', 1], ['minecraft:snowball', 0], ['minecraft:apple', 7]]);
  expect(SLOTS.map((s) => [s.x, s.y])).toEqual([[525.5, 275.5], [525.5, 686], [1162, 435.5]]);
  expect(TITLE.x).toBe(SLOTS[0].x);
  expect(sample(12).fuel).toBe(0);
  expect(sample(13).fuel).toBeCloseTo(0.18);
  expect(sample(31).feed).toBe(0);
  expect(sample(32).feed).toBeCloseTo(0.075);
  expect(sample(33).flame).toBe(0);
  expect(sample(34).flame).toBe(1);
  expect(sample(160)).toMatchObject({ fuel: 1, feed: 0, result: 1 });
});

it('T-TPL-C187-3 铜料预设只换原料和成品，中英文可关闭模糊、单独保存数量字体', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [first, second] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(first).toMatchObject({ title: locale === 'en' ? 'Furnace' : '熔炉', feed: 'minecraft:raw_gold', fuel: 'minecraft:coal', result: 'minecraft:gold_ingot', resultCount: 64, motionBlur: true });
    expect(second).toEqual({ ...first, feed: 'minecraft:raw_copper', result: 'minecraft:copper_ingot' });
    const saved = sanitizeParams(manifest.params!, { ...second, motionBlur: false, countFont: { family: 'embedded:uniform', bold: true, shadow: false } }, { locale });
    expect(saved).toMatchObject({ motionBlur: false, countFont: { family: 'embedded:uniform', bold: true, shadow: false }, titleFont: first!.titleFont });
    expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
  }
});

it('T-TPL-C187-4 入口灰底先到，标题后停，乱序回取、改时长和首末留白', () => {
  const frames = [...Object.values(CUES), 29, 117, 118, 119, 125, 220, 225, 238].flatMap((f) => [f - 1, f, f + 1]);
  const first = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(first);
  expect([3, 4, 10, 13, 224, 225, 228, 238, 239].map((f) => positionAt(f).panel)).toEqual([1080, 995, 138, 0, 0, 11, 424, 1062, 1080]);
  expect([10, 13, 29, 80, 224, 225].map((f) => positionAt(f).y)).toEqual([420, 247, 2, 0, 181, 294]);
  const p = sanitizeParams(manifest.params!, {});
  const def = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(def.duration * 60) + 1).toBe(247);
  for (const f of frames) expect(timeAtRef(f, def, SEG) * 60).toBeCloseTo(f, 7);
  for (const fps of [24, 30, 60]) {
    const win = overlayWindows(fps, 0.2, 2.57, 0.3);
    for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f, 7);
    for (const t of [0, win.duration]) expect(positionAt(refFrameAt(t, win, SEG)).panel).toBe(1080);
  }
});

it('T-TPL-C187-5 入口和出口空场不漏快门薄边，结果角标与火焰分开标定', () => {
  for (const frame of [3, 239, 246]) {
    for (const delta of [-.49, 0, .49]) expect(positionAt(frame + delta).panel).toBe(1080);
  }
  expect(positionAt(224.49).panel).toBe(0);
  expect(positionAt(232).panel / 3).toBeCloseTo(268.333, 3);
  expect(SLOTS[2].bottom).toBe(63.25);
  expect(sample(117).fireAlpha).toBeCloseTo(.52);
  expect(sample(118).fireAlpha).toBe(0);
  expect(sample(119.2).result).toBeLessThan(.32);
  expect(sample(119.8).result).toBeGreaterThan(.7);
});
