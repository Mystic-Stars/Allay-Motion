// C317 角落探签 allay.builtin.corner-peek 的验收测试（docs/templates/corner-peek.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, exposureAt, poseAt, SEG } from '../../packages/templates/corner-peek/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/corner-peek/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.217, 1.467, 0.367);
const at = (f: number) => timeAtRef(f, win, SEG);
const pose = (f: number, o = 0.077) => poseAt(at(f), win, 1080, o);

describe('T-TPL-C317 角落探签', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.corner-peek');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C317-1 大小和参考片逐帧一致：第 7 帧 1.077 倍、第 13 帧原大、第 101 帧 1.09 倍、第 121.5 帧不见；角度不变', () => {
    expect(pose(7).scale).toBeCloseTo(1.077, 3);
    expect(pose(13).scale).toBeCloseTo(1, 3);
    expect(pose(101).scale).toBeCloseTo(1.09, 3);
    expect(pose(121.6).scale).toBe(0);
    expect(pose(7, 0).scale).toBe(1);
    expect(pose(101, 0).scale).toBeCloseTo(1.09, 3);
    expect(pose(50).tilt).toBe(-98);
  });

  it('T-TPL-C317-2 两个预设：弓只换物品，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'bow']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:bow');
  });

  it('T-TPL-C317-3 首末全空（时长改变也成立）；出现的时刻在进入段开头', () => {
    for (const [i, h, o] of [[0.217, 1.467, 0.367], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 1080, 0.077).scale).toBe(0);
      expect(poseAt(w.duration, w, 1080, 0.077).scale).toBe(0);
    }
    expect(appearAt(win)).toBeCloseTo(win.in.start, 9);
  });
});

it('T-TPL-C317-4 实际输出首个点在第 1 帧，缩放围绕画心，尾点与主体分别结束', () => {
  const atFrame = (n: number) => exposureAt(n / 60, win, 360, 0.077);
  expect(atFrame(0).opacity).toBe(0);
  expect(atFrame(1).scale).toBeCloseTo(0.031, 5);
  expect(Math.abs(atFrame(1).x)).toBeLessThan(0.5);
  expect(atFrame(13).x).toBeCloseTo(-11.6, 1);
  expect(atFrame(121).scale).toBeGreaterThan(atFrame(122).scale);
  expect(atFrame(122).opacity).toBeGreaterThan(0);
  expect(atFrame(122).opacity).toBeLessThan(0.5);
  expect(atFrame(123).opacity).toBe(0);
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(125);
});

it('T-TPL-C317-5 长退出不会把尾点带到末帧的快门范围', () => {
  for (const fps of [24, 30, 60, 120]) {
    for (const out of [0.2, 0.367, 3]) {
      const w = overlayWindows(fps, 0.217, 1.467, out);
      for (const t of [0, 0.49 / fps, w.duration - 0.49 / fps, w.duration]) {
        expect(exposureAt(t, w, 1080, 0.077)).toMatchObject({ scale: 0, opacity: 0 });
      }
    }
  }
});
