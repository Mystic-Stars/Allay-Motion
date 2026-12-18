// C197 物品背光片 allay.builtin.halo-backplate 的验收测试（docs/templates/halo-backplate.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的节奏。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, itemAt, poseAt, SEG } from '../../packages/templates/halo-backplate/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/halo-backplate/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.667, 3.333, 0.633);
const at = (f: number) => timeAtRef(f, win, SEG);

describe('T-TPL-C197 物品背光片', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.halo-backplate');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C197-1 圆片和参考片逐帧一致：第 19 帧 1.141 倍、第 28 帧 0.944、第 35 帧原大、第 276 帧不见；物品第 13 帧起跟着出现', () => {
    expect(poseAt(at(19), win, 0.141).disc).toBeCloseTo(1.141, 3);
    expect(poseAt(at(28), win, 0.141).disc).toBeCloseTo(0.944, 3);
    expect(poseAt(at(100), win, 0.141).disc).toBe(1);
    expect(poseAt(at(276.5), win, 0.141).disc).toBe(0);
    expect(poseAt(at(12), win, 0.141).item).toBe(0);
    expect(poseAt(at(13), win, 0.141).item).toBeCloseTo(0.775, 3);
    expect(poseAt(at(19), win, 0).disc).toBe(1);
    expect(itemAt(win)).toBeGreaterThan(appearAt(win));
  });

  it('T-TPL-C197-2 两个预设：绿色背光只换三种颜色，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'emerald']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).rimColor).toBe('#5CFF7A');
  });

  it('T-TPL-C197-3 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[0.667, 3.333, 0.633], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 0.141)).toEqual({ disc: 0, item: 0 });
      expect(poseAt(w.duration, w, 0.141)).toEqual({ disc: 0, item: 0 });
    }
  });
});
