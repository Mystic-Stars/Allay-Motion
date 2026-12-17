// C128 抛光棱面 allay.builtin.polished-facet 的验收测试（docs/templates/polished-facet.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、参考片轨迹的换算和 _lib/ref-track。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, SEG } from '../../packages/templates/polished-facet/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/polished-facet/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 1.167, 1.5, 1.033);
const at = (f: number) => timeAtRef(f, win, SEG);

describe('T-TPL-C128 抛光棱面', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片的帧数', () => {
    expect(manifest.id).toBe('allay.builtin.polished-facet');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
    const d = refDurations(SEG);
    expect([d.inDuration, d.hold, d.outDuration].map((x) => Math.round(x * 1000) / 1000)).toEqual([1.167, 1.5, 1.033]);
  });

  it('T-TPL-C128-1 轨迹和参考片逐帧一致：从画面下边外升起，第 39 帧最窄，第 63 帧 1.139 倍，第 225 帧又最窄，第 241 帧落到下边外', () => {
    const H = 1080;
    expect(poseAt(at(21.5), win, H, 0.139).y).toBeLessThan(-500);
    expect(poseAt(at(39), win, H, 0.139).width).toBeCloseTo(0.3, 2);
    expect(poseAt(at(63), win, H, 0.139).scale).toBeCloseTo(1.139, 3);
    expect(poseAt(at(150), win, H, 0.139).tilt).toBeCloseTo(30.7, 0);
    expect(poseAt(at(225), win, H, 0.139).width).toBeCloseTo(0.3, 2);
    expect(poseAt(at(240), win, H, 0.139).y).toBeLessThan(-490);
    // 竖画幅按画高等比
    expect(poseAt(at(150), win, 1920, 0.139).y).toBeCloseTo((poseAt(at(150), win, H, 0.139).y * 1920) / 1080, 6);
    expect(poseAt(at(63), win, H, 0).scale).toBe(1);
  });

  it('T-TPL-C128-2 ref-track：帧号和时刻互换，三段各自伸缩；折线两端取端点', () => {
    for (const f of [21, 50, 90, 120, 180, 200, 241]) expect(refFrameAt(at(f), win, SEG)).toBeCloseTo(f, 6);
    const long = overlayWindows(60, 1.167, 6, 1.033);
    expect(refFrameAt(timeAtRef(135, long, SEG), long, SEG)).toBeCloseTo(135, 6);
    expect(lerpKeys([[0, 1], [10, 3]], -5)).toBe(1);
    expect(lerpKeys([[0, 1], [10, 3]], 5)).toBe(2);
    expect(lerpKeys([[0, 1], [10, 3]], 50)).toBe(3);
  });

  it('T-TPL-C128-3 两个预设：羽毛只换物品，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'feather']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:feather');
  });

  it('T-TPL-C128-4 首末全空（时长改变也成立）；出现的时刻在进入段开头', () => {
    for (const [i, h, o] of [[1.167, 1.5, 1.033], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 1080, 0.139).scale).toBe(0);
      expect(poseAt(w.duration, w, 1080, 0.139).scale).toBe(0);
    }
    expect(appearAt(win)).toBeCloseTo(win.in.start, 9);
  });
});
