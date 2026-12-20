// C165 元素里程槽 allay.builtin.element-milestones 的验收测试（docs/templates/element-milestones.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的滑入、打字和进度条。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { BAR, charGrow, glyphPose, PANEL, LINE_FROM, NAME_FROM, poseAt, SEG } from '../../packages/templates/element-milestones/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/element-milestones/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 0.575, 12.55, 0.667);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win);

describe('T-TPL-C165 元素里程槽', () => {
  it('manifest 合法：默认参数能装载，叠加层；符文默认用内嵌字体（不缺字体），“标准演示”预设换成标准银河字母', () => {
    expect(manifest.id).toBe('allay.builtin.element-milestones');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(defs.find((d) => d.key === 'runeFont')?.default).toEqual({ family: 'embedded:default' });
    expect(manifest.presets?.find((p) => p.key === 'standard')?.params.runeFont).toEqual({ family: 'minecraft:alt' });
  });

  it('T-TPL-C165-1 按参考片逐帧：第 7 帧还几乎全在画面上边外，第 40–793 帧落定，第 832 帧滑出', () => {
    expect(pose(7).lift).toBeGreaterThan(250);
    for (const f of [40, 300, 793]) expect(pose(f).lift).toBeCloseTo(0, 3);
    expect(pose(831.9).lift).toBeGreaterThan(260);
  });

  it('T-TPL-C165-2 字每 2 帧冒一个；进度条第 126 帧起匀速填，第 300 帧约 28%，第 748 帧满；深色预览第 424 帧到头', () => {
    expect(charGrow(NAME_FROM, 0, 17.9)).toBe(0);
    expect(charGrow(NAME_FROM, 0, 20)).toBe(1);
    expect(charGrow(NAME_FROM, 4, 26)).toBe(0);
    expect(charGrow(LINE_FROM, 13, 68)).toBe(1);
    expect(pose(126).fill).toBeCloseTo(0, 3);
    expect(pose(300).fill).toBeCloseTo(0.28, 2);
    expect(pose(748).fill).toBeCloseTo(1, 3);
    expect(pose(300).preview).toBeCloseTo(0.557, 3);
    expect(pose(424).preview).toBeCloseTo(1, 3);
  });

  it('T-TPL-C165-3 预设没有未知键；首末全空（时长改变也成立）', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'quick-quest']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).name).toBe('SLAY THE DRAGON');
    for (const [i, h, o] of [[0.575, 12.55, 0.667], [0.2, 2, 0.2], [3, 24, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w).visible).toBe(false);
      expect(poseAt(w.duration, w).visible).toBe(false);
    }
  });

  it('T-TPL-C165-4 默认输出含首尾 840 帧，按实际采样时刻量底边和进度', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(Math.ceil(w.duration * 60 - 1e-6) + 1).toBe(840);
    for (const f of [0, 1, 6, 832, 838, 839]) expect(poseAt(f / 60, w).visible).toBe(false);
    for (const [f, bottom] of [[7, 2], [12, 44], [20, 73], [40, 91], [813, 77], [825, 45], [831, 4]] as const) {
      const a = poseAt(f / 60, w);
      expect(a.visible).toBe(true);
      expect(a.frame).toBeCloseTo(f, 8);
      expect(Math.abs((PANEL.bottom - a.lift) / 3 - bottom)).toBeLessThanOrEqual(1);
    }
    for (const [f, end] of [[300, 340], [500, 392], [700, 444]] as const) {
      const right = BAR.left + poseAt(f / 60, w).fill * (BAR.right - BAR.left);
      expect(Math.abs(right / 3 - end)).toBeLessThanOrEqual(1);
    }
  });

  it('T-TPL-C165-5 字脚固定，词间留拍，经验标签早于说明', () => {
    expect(glyphPose(17, 0, true).y).toBe(0);
    expect(glyphPose(18, 0, true).y).toBeGreaterThan(0);
    expect(glyphPose(26, 5, true).y).toBe(0);
    expect(glyphPose(27, 5, true).y).toBeGreaterThan(0);
    expect(glyphPose(27, 0, true).y).toBeGreaterThan(1.2);
    expect(glyphPose(40, 0, false, true).y).toBeGreaterThan(0);
    expect(glyphPose(40, 0, false).y).toBe(0);
    expect(glyphPose(42, 0, false).y).toBeGreaterThan(0);
    expect(glyphPose(90, 13, false)).toEqual({ x: 1, y: 1 });
  });
});
