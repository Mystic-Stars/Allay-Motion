// C183 整物放大窗 allay.builtin.specimen-loupe 的验收测试（docs/templates/specimen-loupe.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和每格按参考片帧号的节奏。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { cellScale, COLS, onFrame, outFrame, ROWS, SEG, TINTS } from '../../packages/templates/specimen-loupe/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/specimen-loupe/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 2.55, 2.8, 0.883);
const at = (f: number) => timeAtRef(f, win, SEG);

describe('T-TPL-C183 整物放大窗', () => {
  it('manifest 合法：默认参数能装载；28 格各有颜色', () => {
    expect(manifest.id).toBe('allay.builtin.specimen-loupe');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
    expect(TINTS).toHaveLength(COLS * ROWS);
  });

  it('T-TPL-C183-1 依次冒出：第 0 个在第 3 帧、第 27 个在第 137 帧；每个 6 帧长满、第 8–12 帧 1.07 倍', () => {
    expect(onFrame(0)).toBe(3);
    expect(onFrame(27)).toBeCloseTo(137, 0);
    expect(cellScale(at(2), win, 0, 0.07)).toBe(0);
    expect(cellScale(at(9), win, 0, 0.07)).toBeCloseTo(1, 6);
    expect(cellScale(at(13), win, 0, 0.07)).toBeCloseTo(1.07, 6);
    expect(cellScale(at(100), win, 27, 0.07)).toBe(0);
    expect(cellScale(at(200), win, 27, 0.07)).toBe(1);
    expect(cellScale(at(13), win, 0, 0)).toBe(1);
  });

  it('T-TPL-C183-2 依次退出：第 k 个从第 321 + k 帧起先胀到 1.07 倍，24 帧后收没', () => {
    expect(outFrame(5)).toBe(326);
    expect(cellScale(at(331), win, 0, 0.07)).toBeCloseTo(1.07, 6);
    expect(cellScale(at(345.5), win, 0, 0.07)).toBe(0);
    expect(cellScale(at(345.5), win, 27, 0.07)).toBe(1);
    expect(cellScale(at(353), win, 27, 0.07)).toBeCloseTo(1.07, 6);
  });

  it('T-TPL-C183-3 两个预设：原色只关染色，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'plain']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).tint).toBe(false);
  });

  it('T-TPL-C183-4 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[2.55, 2.8, 0.883], [0.5, 0.2, 0.2], [6, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (let n = 0; n < COLS * ROWS; n++) {
        expect(cellScale(0, w, n, 0.07)).toBe(0);
        expect(cellScale(w.duration, w, n, 0.07)).toBe(0);
      }
    }
  });
});
