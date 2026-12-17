// C236 里程碑陈列格 allay.builtin.milestone-shelves 的验收测试（docs/templates/milestone-shelves.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、预设和按参考片 203 的格子轨迹（_lib/src/slot-row.ts）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { refDurations } from '../../packages/templates/_lib/src/ref-track';
import { SLOT_CARD_DURATIONS } from '../../packages/templates/_lib/src/slot-card';
import { ROW_SEG, slotScreenY } from '../../packages/templates/_lib/src/slot-row';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/milestone-shelves/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C236 里程碑陈列格', () => {
  it('manifest 合法：默认参数能装载；默认五格、八个格内容字段；时长默认值按参考片的三段', () => {
    expect(manifest.id).toBe('allay.builtin.milestone-shelves');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.slots).toBe(5);
    }
    expect(defs.filter((d) => /^slot\d$/.test(d.key))).toHaveLength(8);
    const ref = refDurations(ROW_SEG);
    for (const k of ['inDuration', 'hold', 'outDuration'] as const) {
      expect(defs.find((d) => d.key === k)?.default).toBeCloseTo(SLOT_CARD_DURATIONS[k], 6);
      expect(SLOT_CARD_DURATIONS[k]).toBeCloseTo(ref[k], 2);
    }
  });

  it('T-TPL-C236-1 按参考片 203 逐帧：第一格第 8 帧格心在 893、第 58 帧停稳在 539.5；后一格晚 4 帧；第 182 帧全部落出画面', () => {
    expect(slotScreenY(8, 0, 5)).toBeCloseTo(893, 6);
    expect(slotScreenY(12, 1, 5)).toBeCloseTo(893, 6);
    expect(slotScreenY(58, 0, 5)).toBeCloseTo(539.5, 6);
    expect(slotScreenY(90, 4, 5)).toBeCloseTo(539.5, 6);
    for (let i = 0; i < 5; i++) expect(slotScreenY(ROW_SEG.outEnd, i, 5) - 140).toBeGreaterThan(1080);
    // 格数变了整行仍在同样的帧数里进出完
    for (const n of [1, 3, 8]) expect(slotScreenY(ROW_SEG.outEnd, n - 1, n) - 140).toBeGreaterThan(1080);
  });

  it('T-TPL-C236-2 两个预设没有未知键，第二个改的值确实传进去', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'trophies']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    const p = applyPreset(defs, presets[1]!, { locale: 'en' });
    for (const [k, v] of Object.entries(presets[1]!.params)) expect(p[k]).toEqual(v);
  });
});