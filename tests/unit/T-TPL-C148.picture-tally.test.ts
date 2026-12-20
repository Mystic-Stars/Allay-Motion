// C148 换图记次 allay.builtin.picture-tally 的验收测试（docs/templates/picture-tally.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹、换图和数量。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, SEG, swapAt } from '../../packages/templates/picture-tally/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/picture-tally/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 1.392, 0.1, 1.483);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win, 5, 59);

describe('T-TPL-C148 换图记次', () => {
  it('manifest 合法：默认参数能装载，叠加层，七张图', () => {
    expect(manifest.id).toBe('allay.builtin.picture-tally');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(defs.filter((d) => /^image\d$/.test(d.key))).toHaveLength(7);
  });

  it('T-TPL-C148-1 按参考片逐帧：第 86 帧摆正停在中心；进入时右边高、退出时左边高；第 180 帧落到画面下边', () => {
    expect(pose(86).y).toBeCloseTo(0, 3);
    expect(pose(86).tilt).toBeCloseTo(0, 3);
    expect(pose(10).tilt).toBeGreaterThan(10);
    expect(pose(170).tilt).toBeLessThan(-5);
    expect(540 - pose(179.9).y).toBeGreaterThan(1200);
  });

  it('T-TPL-C148-2 贴图每 8 帧换一张（第 11 帧换第二张）；数量从 5 涨到 59', () => {
    expect(pose(10.5).image).toBe(0);
    expect(pose(11.5).image).toBe(1);
    expect(pose(19.5).image).toBe(2);
    expect(pose(14).count).toBe(8);
    expect(pose(164).count).toBe(54);
    expect(poseAt(timeAtRef(164, win, SEG), win, 0, 540).count).toBeGreaterThan(poseAt(timeAtRef(14, win, SEG), win, 0, 540).count);
    expect(swapAt(1, win)).toBeCloseTo(timeAtRef(11, win, SEG), 9);
    expect(swapAt(0, win)).toBeNull();
  });

  it('T-TPL-C148-3 预设没有未知键；首末全空（时长改变也成立）；出现的时刻在进入段开头', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'picture-pair']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).images).toBe(2);
    for (const [i, h, o] of [[1.392, 0.1, 1.483], [0.3, 0, 0.3], [4, 12, 4]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 5, 59).visible).toBe(false);
      expect(poseAt(w.duration, w, 5, 59).visible).toBe(false);
    }
    expect(appearAt(win)).toBeCloseTo(timeAtRef(4, win, SEG), 9);
  });
});

it('T-TPL-C148-4 默认 184 帧，换图与提示同步，计数按各自的帧号进位', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  const at = (f: number) => poseAt(f / 60, w, 5, 59);
  expect(w.duration * 60).toBeCloseTo(183, 10);
  for (const frame of [0, 1, 2, 181, 182, 183]) expect(at(frame).visible).toBe(false);
  expect(at(3).visible && at(180).visible).toBe(true);
  for (const [i, frame] of [11, 19, 27, 35, 44, 51, 59, 67, 75, 83, 91, 99, 107, 115, 123, 131, 139, 147, 156, 163, 171, 179].entries()) {
    expect(swapAt(i + 1, w)).toBeCloseTo(frame / 60, 10);
    expect([frame - 1, frame, frame + 1].map((n) => at(n).image)).toEqual([i, i + 1, i + 1]);
  }
  expect([14, 45, 86, 88, 156, 164, 86].map((n) => at(n).count)).toEqual([8, 18, 30, 31, 52, 54, 30]);
  expect(at(10).tilt).toBeCloseTo(20, 1);
  expect(at(170).tilt).toBeCloseTo(-18, 1);
  expect(at(88).shine).toBeCloseTo(0.86);
  expect(poseAt(88 / 60, w, 59, 5).count).toBe(33);
});
