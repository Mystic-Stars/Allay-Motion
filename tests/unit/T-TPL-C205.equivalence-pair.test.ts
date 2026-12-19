// C205 等价对照 allay.builtin.equivalence-pair 的验收测试（docs/templates/equivalence-pair.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的出场顺序、弹出曲线和收起。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { EQUALS, EQUALS_S, EXIT_S, LEFT, LEFT_S, PIVOT, RIGHT, RIGHT_S, SEG } from '../../packages/templates/equivalence-pair/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/equivalence-pair/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C205 等价对照', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.equivalence-pair');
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

  it('T-TPL-C205-1 默认 60 fps 从第 2、61、82 帧开始弹出，保留最初几帧的微小轮廓', () => {
    const d = defaultParams(defs, { locale: 'en' });
    const w = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(w.duration * 60).toBeCloseTo(284, 10);
    for (const frame of [111, 241, 260, 277, 278, 283]) {
      expect(refFrameAt(frame / 60, w, SEG)).toBeCloseTo(frame, 9);
    }
    for (const [keys, first] of [[LEFT_S, 2], [EQUALS_S, 61], [RIGHT_S, 82]] as const) {
      expect(lerpKeys(keys, first - 1)).toBe(0);
      expect(lerpKeys(keys, first)).toBeGreaterThan(0);
      expect(timeAtRef(first, w, SEG) * 60).toBeCloseTo(first, 6);
    }
    expect(lerpKeys(EQUALS_S, 62) * EQUALS.width).toBeCloseTo(8, 0);
    expect(lerpKeys(EQUALS_S, 64) * EQUALS.width).toBeCloseTo(62, 0);
    expect(lerpKeys(EQUALS_S, 70)).toBeCloseTo(1.13, 3);
    expect(Math.max(...LEFT_S.map(([, v]) => v))).toBeCloseTo(1.127, 3);
    expect(lerpKeys(LEFT_S, 40)).toBe(1);
    expect(lerpKeys(RIGHT_S, 120)).toBe(1);
    expect(lerpKeys(EQUALS_S, 100)).toBe(1);
  });

  it('T-TPL-C205-2 摆法：左右两件、“=”在中间，数量字在各自物品的右下', () => {
    expect(LEFT.x).toBeLessThan(EQUALS.x);
    expect(EQUALS.x).toBeLessThan(RIGHT.x);
    for (const p of [LEFT, RIGHT]) {
      expect(p.count.x).toBeGreaterThan(p.x);
      expect(p.count.y).toBeGreaterThan(p.y);
    }
    expect(EQUALS.gap + EQUALS.bar).toBeCloseTo(67, 0);
    expect(LEFT.count.px * 7).toBeCloseTo(58, 0);
    expect(RIGHT.count.y - LEFT.count.y).toBe(4);
    expect(Math.abs(PIVOT.x - EQUALS.x)).toBeLessThan(5);
  });

  it('T-TPL-C205-3 第 241 帧起整道越缩越快，第 277.5 帧收没；参考片帧号和时刻互逆（时长改变也成立）', () => {
    expect(lerpKeys(EXIT_S, 200)).toBe(1);
    expect(lerpKeys(EXIT_S, 277.5)).toBe(0);
    const d = (f: number) => lerpKeys(EXIT_S, f) - lerpKeys(EXIT_S, f + 4);
    expect(d(263)).toBeGreaterThan(d(245));
    for (const [i, h, o] of [[1.85, 2.167, 0.625], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 100, 260]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
