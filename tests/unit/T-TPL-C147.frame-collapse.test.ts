// C147 格框崩落 allay.builtin.frame-collapse 的验收测试（docs/templates/frame-collapse.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、盖板和物品格的像素画、裂开和碎开的时刻。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { bevelRects } from '../../packages/templates/_lib/src/slot-row';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { destroyBlockSeeds, TICKS_PER_SECOND } from '../../packages/templates/_lib/src/vanilla-particles';
import { COVER_FRAME, COVER_S, CRACK_FRAMES, crackStage, ITEM_SIZE, SEG, SHATTER, SLOT_FRAME, SLOT_S } from '../../packages/templates/frame-collapse/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/frame-collapse/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

/** 格框像素 (x, y) 最后画上的颜色 */
const colorAt = (frame: typeof COVER_FRAME, x: number, y: number): string | null => {
  let c: string | null = null;
  for (const r of bevelRects(frame)) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) c = r.color;
  return c;
};

describe('T-TPL-C147 格框崩落', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.frame-collapse');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C147-1 盖板和物品格是切角黑描边的像素画；物品格中间是格底，物品放得下', () => {
    for (const f of [COVER_FRAME, SLOT_FRAME]) {
      expect(colorAt(f, 0, 0)).toBeNull();
      expect(colorAt(f, 1, 0)).toBe('#000000');
      expect(colorAt(f, 1, 1)).toBe('#000000');
    }
    const mid = SLOT_FRAME.size / 2;
    expect(colorAt(SLOT_FRAME, mid, mid)).toBe(SLOT_FRAME.fill);
    const border = 1 + SLOT_FRAME.rings.reduce((s, r) => s + r.w, 0);
    expect(ITEM_SIZE).toBeLessThanOrEqual(SLOT_FRAME.size - 2 * border);
    expect(colorAt(COVER_FRAME, mid - 1, mid - 1)).toBe(COVER_FRAME.fill);
  });

  it('T-TPL-C147-2 盖板第 1–10 帧弹出来，裂纹在碎开前裂满十级，碎开那一帧换成物品格，第 182.5 帧缩没', () => {
    expect(lerpKeys(COVER_S, SEG.inStart)).toBe(0);
    expect(lerpKeys(COVER_S, 7)).toBeGreaterThan(1);
    expect(lerpKeys(COVER_S, 10)).toBe(1);
    expect(CRACK_FRAMES).toHaveLength(10);
    expect(CRACK_FRAMES[9]).toBeLessThan(SHATTER.frame);
    expect(crackStage(23)).toBe(-1);
    expect(crackStage(24)).toBe(0);
    expect(crackStage(45)).toBe(2);
    expect(crackStage(SHATTER.frame)).toBe(9);
    expect(SLOT_S[0]?.[0]).toBe(SHATTER.frame);
    expect(lerpKeys(SLOT_S, 120)).toBe(1);
    expect(lerpKeys(SLOT_S, SEG.outEnd)).toBeCloseTo(0, 9);
    // 碎块照原版的方块破坏粒子：每边 5 块、按位置取盖板的花纹；最长寿命（原版 4 / 0.1 tick 乘寿命倍数）在停留段里就到了
    const seeds = destroyBlockSeeds(() => 0.5, SHATTER.rules);
    expect(seeds).toHaveLength(125);
    const maxTicks = Math.trunc((SHATTER.rules.lifeScale * 4) / 0.1);
    expect(SHATTER.frame + (maxTicks / TICKS_PER_SECOND) * 60).toBeLessThan(SEG.outStart);
  });

  it('T-TPL-C147-3 参考片帧号和时刻互逆（时长改变也成立）', () => {
    for (const [i, h, o] of [[1.842, 1, 0.225], [0.1, 0.1, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 80, 175]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
