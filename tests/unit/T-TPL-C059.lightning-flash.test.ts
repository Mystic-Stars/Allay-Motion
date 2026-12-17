// 059 闪电 allay.builtin.lightning-flash 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/lightning-flash.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（折线、四边形、闪光的强度曲线）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import {
  afterBoltAlpha,
  boltQuads,
  boltShape,
  BRANCH_SEGMENTS,
  flashCoverage,
  flashIn,
  flashOut,
  LAYER_HALF_WIDTHS,
  quadCount,
  residualAlpha,
  SEGMENT_BLOCKS,
  SEGMENTS,
  strikeHit,
  strikeReveal,
} from '../../packages/templates/lightning-flash/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/lightning-flash/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration' && p.type !== 'integer' && p.type !== 'number') throw new Error(key);
  return [p.min, p.max];
};

/** 测试用的确定的随机数（线性同余） */
const lcg = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

describe('T-TPL-C059 闪电', () => {
  it('T-TPL-C059-1 manifest 合法，默认参数清洗后不变；转场、分组 particles、三段时间线、总时长在 0.1–30 秒；默认音效是雷声和落雷声', () => {
    expect(manifest.id).toBe('allay.builtin.lightning-flash');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.thunderSound).toBe('minecraft:entity.lightning_bolt.thunder');
    expect(d.impactSound).toBe('minecraft:entity.lightning_bolt.impact');
    expect(d.branches).toBe(2);
  });

  it('T-TPL-C059-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C059-3 折线：主干 9 个节点从地面到顶上，落点在 x = 0，每段偏移是 −5…5 格的整数；分支从主干节点岔出、往下走 3 段、每段 −15…15 格', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = boltShape(lcg(seed), 5);
      expect(s.trunk).toHaveLength(SEGMENTS + 1);
      expect(s.trunk[0]).toEqual([0, 0]);
      s.trunk.forEach((p, n) => expect(p[1]).toBe(n));
      for (let n = 0; n < SEGMENTS; n++) {
        const d = (s.trunk[n + 1]![0] - s.trunk[n]![0]) * SEGMENT_BLOCKS;
        expect(Math.abs(d - Math.round(d))).toBeLessThan(1e-9);
        expect(Math.abs(d)).toBeLessThanOrEqual(5);
      }
      expect(s.branches).toHaveLength(5);
      s.branches.forEach((br, b) => {
        const start = SEGMENTS - 1 - b;
        expect(br).toHaveLength(BRANCH_SEGMENTS + 1);
        expect(br[0]).toEqual(s.trunk[start]);
        expect(br.at(-1)![1]).toBeGreaterThanOrEqual(0);
        for (let k = 0; k + 1 < br.length; k++) {
          expect(br[k + 1]![1]).toBe(br[k]![1] - 1);
          expect(Math.abs((br[k + 1]![0] - br[k]![0]) * SEGMENT_BLOCKS)).toBeLessThanOrEqual(15);
        }
      });
    }
    // 同一串随机数同一个形状（确定性），分支数在 0–5 里截
    expect(boltShape(lcg(7), 2)).toEqual(boltShape(lcg(7), 2));
    expect(boltShape(lcg(7), 9).branches).toHaveLength(5);
    expect(boltShape(lcg(7), -1).branches).toHaveLength(0);
  });

  it('T-TPL-C059-4 四边形：(8 + 3 × 分支) × 4 层，先外层后内层；上下边水平、相邻两段在节点处接上；主干往上变宽', () => {
    const s = boltShape(lcg(3), 2);
    const quads = boltQuads(s, { x: 10, y: -200, segment: 100, coreHalfWidth: 2 });
    expect(quads).toHaveLength(quadCount(2));
    expect(quadCount(2)).toBe((SEGMENTS + 2 * BRANCH_SEGMENTS) * LAYER_HALF_WIDTHS.length);
    expect(quads[0]!.layer).toBe(3);
    expect(quads.at(-1)!.layer).toBe(0);
    for (const q of quads) {
      const c = q.corners;
      expect(c[1]).toBe(c[3]);
      expect(c[5]).toBe(c[7]);
      expect(c[5]).toBeGreaterThan(c[1]);
    }
    const core = quads.filter((q) => q.layer === 0).slice(0, SEGMENTS);
    expect(core[0]!.corners[1]).toBe(-200);
    expect((core[0]!.corners[0] + core[0]!.corners[2]) / 2).toBe(10);
    for (let n = 0; n + 1 < SEGMENTS; n++) {
      // 这一段的上边就是下一段的下边
      expect(core[n]!.corners[6]).toBeCloseTo(core[n + 1]!.corners[0], 9);
      expect(core[n]!.corners[7]).toBe(core[n + 1]!.corners[1]);
    }
    const halfW = (q: (typeof quads)[number]) => (q.corners[2] - q.corners[0]) / 2;
    expect(halfW(core[0]!)).toBeCloseTo(2, 9);
    expect(halfW(core[SEGMENTS - 1]!)).toBeGreaterThan(halfW(core[0]!));
    // 最外层的半宽是最内层的 7 倍
    expect(halfW(quads[0]!)).toBeCloseTo(14, 9);
  });

  it('T-TPL-C059-5 闪光：进入阶段从 0 到精确的 1，劈到地面前是 0、劈到时先闪一下；退出阶段从精确的 1 到精确的 0，余光闪一下；覆盖率在 F = 1 时整屏全满', () => {
    expect(flashIn(0)).toBe(0);
    expect(flashIn(1)).toBe(1);
    expect(flashIn(strikeHit(0) - 0.01)).toBe(0);
    expect(flashIn(strikeHit(0) + 0.06)).toBeCloseTo(0.6, 9);
    expect(flashIn(strikeHit(0) + 0.18)).toBeCloseTo(0.3, 9);
    for (let p = 0; p <= 1; p += 0.01) expect(flashIn(p)).toBeGreaterThanOrEqual(0);
    expect(flashOut(0, 0.6)).toBe(1);
    expect(flashOut(1, 0.6)).toBe(0);
    expect(flashOut(0.47, 0.6)).toBeCloseTo(0.33, 9);
    expect(flashOut(0.47, 0)).toBe(0);
    for (const g of [0, 0.3, 1]) {
      expect(flashCoverage(1, g)).toBe(1);
      expect(flashCoverage(0, g)).toBe(0);
    }
    expect(flashCoverage(0.5, 0)).toBeGreaterThan(flashCoverage(0.5, 1));
  });

  it('T-TPL-C059-6 闪电的显隐：劈的进度 0 → 1，三道依次；残影只在退出前 0.3；余光里的闪电灭一下再亮，afterFlash = 0 时没有；剪辑点前后一帧都是全白', () => {
    expect(strikeReveal(0, 0)).toBe(0);
    expect(strikeReveal(strikeHit(0), 0)).toBe(1);
    expect(strikeReveal(strikeHit(0), 1)).toBeLessThan(1);
    expect(strikeHit(2)).toBeLessThan(1);
    expect(residualAlpha(0)).toBe(0);
    expect(residualAlpha(0.15)).toBeCloseTo(0.5, 9);
    expect(residualAlpha(0.3)).toBe(0);
    expect(afterBoltAlpha(0.5, 0.6)).toBe(0.6);
    expect(afterBoltAlpha(0.57, 0.6)).toBe(0);
    expect(afterBoltAlpha(0.65, 0.6)).toBeGreaterThan(0);
    expect(afterBoltAlpha(0.5, 0)).toBe(0);
    expect(afterBoltAlpha(1, 1)).toBe(0);
    // 剪辑点 ± 一帧：进入进度 1、退出进度 0
    for (const [i, h, o] of [[0.5, 0.1, 0.9], [0.3, 0, 0.4], [3, 3, 4]] as const) {
      const w = transitionWindows(60, i, h, o);
      const pad = 1 / 60;
      expect(w.in.end).toBeLessThanOrEqual(w.cutTime - pad + 1e-9);
      expect(w.out.start).toBeGreaterThanOrEqual(w.cutTime + pad - 1e-9);
    }
  });
});
