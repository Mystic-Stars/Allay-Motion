// C253 带签物堆 allay.builtin.labelled-cache 的验收测试（docs/templates/labelled-cache.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、出场顺序、牌子展开、字的顺序和收起。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { EXIT_SY, GLYPH_FADE, GLYPH_RISE, GROUP_S, ITEMS, PLATE_H, PLATE_SCREEN_W, SEG, TEXT_S, glyphTiming } from '../../packages/templates/labelled-cache/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/labelled-cache/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C253 带签物堆', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.labelled-cache');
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

  it('T-TPL-C253-1 四件按前中、左、右、后上的顺序冒出来（两边和后上那颗先冲过头再回落），第 40 帧都回到原大；整堆冲到 1.23 倍，第 112 帧缩到 0.96 倍', () => {
    const first = ITEMS.map((it) => it.s.find(([, v]) => v > 0)![0]);
    expect(first).toEqual([6, 2, 3, 1]);
    for (const it of ITEMS) expect(lerpKeys(it.s, 40)).toBe(1);
    expect(Math.max(...GROUP_S.map(([, v]) => v))).toBeCloseTo(1.225, 3);
    expect(lerpKeys(GROUP_S, 112)).toBe(0.96);
    expect(lerpKeys(GROUP_S, 150)).toBe(0.96);
  });

  it('T-TPL-C253-2 牌子先垂下来，再一边弹字一边越变越宽（先快后慢）；字从第 42 帧起一个个从牌子下沿里升上来、越往后越晚越慢、越来越不透明', () => {
    expect(lerpKeys(PLATE_H, 31)).toBe(0);
    expect(lerpKeys(PLATE_H, 34)).toBe(1);
    expect(lerpKeys(PLATE_SCREEN_W, 32)).toBeLessThan(20);
    expect(lerpKeys(PLATE_SCREEN_W, 69)).toBe(556);
    // 先快后慢：第 40–50 帧变宽的比第 55–65 帧的多
    expect(lerpKeys(PLATE_SCREEN_W, 50) - lerpKeys(PLATE_SCREEN_W, 40)).toBeGreaterThan(3 * (lerpKeys(PLATE_SCREEN_W, 65) - lerpKeys(PLATE_SCREEN_W, 55)));
    // 第 4 个字出现时牌子已经展开到大半，牌子最宽之后不久升满
    const k4 = glyphTiming(3);
    expect(lerpKeys(PLATE_SCREEN_W, k4.start)).toBeGreaterThan(0.85 * 556);
    expect(k4.start + k4.frames).toBe(71);
    // 越往后的字开始得越晚、升得越慢；表外的字接着往后排
    const ts = [0, 1, 2, 3, 4].map(glyphTiming);
    expect(ts[0]).toEqual({ start: 42, frames: 6 });
    for (let i = 1; i < ts.length; i++) {
      expect(ts[i]!.start).toBeGreaterThan(ts[i - 1]!.start);
      expect(ts[i]!.frames).toBeGreaterThanOrEqual(ts[i - 1]!.frames);
    }
    expect(lerpKeys(GLYPH_RISE, 0)).toBe(-1);
    expect(lerpKeys(GLYPH_RISE, 1)).toBe(0);
    expect(lerpKeys(GLYPH_FADE, -0.5)).toBe(0);
    expect(lerpKeys(GLYPH_FADE, 1)).toBe(1);
    expect(lerpKeys(TEXT_S, 60)).toBeGreaterThan(1.2);
    expect(lerpKeys(TEXT_S, 120)).toBe(1);
  });

  it('T-TPL-C253-3 第 158 帧起整堆往下压扁，第 176.5 帧收没；参考片帧号和时刻互逆（时长改变也成立）', () => {
    expect(lerpKeys(EXIT_SY, 150)).toBe(1);
    expect(lerpKeys(EXIT_SY, 176.5)).toBe(0);
    for (const [i, h, o] of [[1.742, 0.9, 0.325], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 120, 170]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});

it('T-TPL-C253-4 第 1 帧前景、后 3 帧黑牌残边与透明终点', async () => {
  const { lastPlate, EXIT_DX } = await import('../../packages/templates/labelled-cache/src/layout');
  const d = refDurations(SEG);
  const w = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(Math.round(w.duration * 60) + 1).toBe(180);
  for (let i = 0; i < 180; i++) expect(refFrameAt(i / 60, w, SEG)).toBeCloseTo(i, 7);
  expect(lerpKeys(ITEMS[3]!.s, refFrameAt(1 / 60, w, SEG))).toBeGreaterThan(0);
  expect(lerpKeys(EXIT_DX, 174)).toBe(14.5);
  expect([176, 177, 178, 179].map(f => lastPlate(f).width)).toEqual([43, 32, 14, 0]);
  expect(lastPlate(178)).toEqual({ width: 14, height: 3, x: 340 });
});
