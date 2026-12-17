// C207 物件挂牌 allay.builtin.inventory-nameplate 的验收测试（docs/templates/inventory-nameplate.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的节奏。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { scaleAt, SEG } from '../../packages/templates/inventory-nameplate/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/inventory-nameplate/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.242, 1.333, 0.367);
const at = (f: number) => timeAtRef(f, win, SEG);

describe('T-TPL-C207 物件挂牌', () => {
  it('manifest 合法：默认参数能装载，名牌文字两种语言', () => {
    expect(manifest.id).toBe('allay.builtin.inventory-nameplate');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.label).toBe(locale === 'en' ? 'Custom Text' : '自定义文字');
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C207-1 大小和参考片逐帧一致：第 15 帧 1.084 倍、第 18 帧原大、第 110 帧 0.711、第 118 帧不见', () => {
    expect(scaleAt(at(4), win, 0.084)).toBe(0);
    expect(scaleAt(at(15), win, 0.084)).toBeCloseTo(1.084, 3);
    expect(scaleAt(at(18), win, 0.084)).toBeCloseTo(1, 3);
    expect(scaleAt(at(60), win, 0.084)).toBe(1);
    expect(scaleAt(at(110), win, 0.084)).toBeCloseTo(0.711, 3);
    expect(scaleAt(at(118.5), win, 0.084)).toBe(0);
    expect(scaleAt(at(15), win, 0)).toBe(1);
  });

  it('T-TPL-C207-2 两个预设：平原小屋只换结构，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'house']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).structure).toBe('minecraft:village/plains/houses/plains_small_house_1');
  });

  it('T-TPL-C207-3 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[0.242, 1.333, 0.367], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(scaleAt(0, w, 0.084)).toBe(0);
      expect(scaleAt(w.duration, w, 0.084)).toBe(0);
    }
  });
});
