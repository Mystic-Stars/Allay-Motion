// C181 悬点拾光 allay.builtin.hover-spark-token 的验收测试（docs/templates/hover-spark-token.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, SEG } from '../../packages/templates/hover-spark-token/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/hover-spark-token/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 1.167, 4.067, 0.65);
const at = (f: number) => timeAtRef(f, win, SEG);
const pose = (f: number, bob = 1) => poseAt(at(f), win, 1080, 0.054, bob);

describe('T-TPL-C181 悬点拾光', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.hover-spark-token');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C181-1 大小和浮动跟参考片逐帧一致：第 44 帧 1.054 倍，第 48、256 帧在最高处（中心比画面中心高 54），第 104、308 帧最低（高 14）', () => {
    expect(pose(44).scale).toBeCloseTo(1.054, 3);
    expect(pose(150).scale).toBe(1);
    expect(pose(362).scale).toBe(0);
    expect(pose(104).y).toBeCloseTo(14, 0);
    expect(pose(308).y).toBeCloseTo(14, 0);
    expect(pose(53).y).toBeCloseTo(54, 0);
    expect(pose(104, 0).y).toBe(34);
    expect(pose(150).tilt).toBeCloseTo(38.3, 6);
  });

  it('T-TPL-C181-2 扫光只在第 160–192 帧，从下端扫到上端', () => {
    expect(pose(150).sheen).toBeUndefined();
    expect(pose(160).sheen).toBeCloseTo(-1.3, 6);
    expect(pose(176).sheen).toBeCloseTo(0, 6);
    expect(pose(192).sheen).toBeCloseTo(1.3, 6);
    expect(pose(200).sheen).toBeUndefined();
  });

  it('T-TPL-C181-3 两个预设：弩只换物品，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'crossbow']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:crossbow');
  });

  it('T-TPL-C181-4 首末全空（时长改变也成立）；出现的时刻在进入段开头', () => {
    for (const [i, h, o] of [[1.167, 4.067, 0.65], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 1080, 0.054, 1).scale).toBe(0);
      expect(poseAt(w.duration, w, 1080, 0.054, 1).scale).toBe(0);
    }
    expect(appearAt(win)).toBeCloseTo(win.in.start, 9);
  });
});
