// C199 数量角签 allay.builtin.quantity-tab 的验收测试（docs/templates/quantity-tab.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的节奏、读数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { poseAt, quantityText, SEG } from '../../packages/templates/quantity-tab/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/quantity-tab/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.375, 1.467, 0.417);
const at = (f: number) => timeAtRef(f, win, SEG);
const pose = (f: number) => poseAt(at(f), win, 1, 64, 0.13);

describe('T-TPL-C199 数量角签', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.quantity-tab');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C199-1 读数和参考片逐帧一致：第 22 帧以前 ×1，第 25 帧 ×4、第 37 帧 ×18、第 58 帧 ×41、第 79 帧起 ×64', () => {
    const read = (f: number) => quantityText(pose(f).value);
    expect([read(10), read(25), read(28), read(37), read(58), read(79), read(100)]).toEqual(['x1', 'x4', 'x8', 'x18', 'x41', 'x64', 'x64']);
  });

  it('T-TPL-C199-2 大小：第 9–14 帧 1.13 倍、第 21 帧原大、第 117 帧 1.088 倍、第 133 帧不见；字第 79 帧 1.36 倍', () => {
    expect(pose(12).scale).toBeCloseTo(1.13, 3);
    expect(pose(21).scale).toBeCloseTo(1, 3);
    expect(pose(117).scale).toBeCloseTo(1.088, 3);
    expect(pose(133.5).scale).toBe(0);
    expect(pose(30).text).toBe(1);
    expect(pose(90).text).toBeCloseTo(1.36, 3);
    expect(poseAt(at(12), win, 1, 64, 0).scale).toBe(1);
  });

  it('T-TPL-C199-3 两个预设：一组钻石只换物品和读数，没有未知键；往下数也行', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'diamonds']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:diamond');
    expect(poseAt(at(100), win, 64, 1, 0.13).value).toBe(1);
  });

  it('T-TPL-C199-4 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[0.375, 1.467, 0.417], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 1, 64, 0.13).scale).toBe(0);
      expect(poseAt(w.duration, w, 1, 64, 0.13).scale).toBe(0);
    }
  });
});
