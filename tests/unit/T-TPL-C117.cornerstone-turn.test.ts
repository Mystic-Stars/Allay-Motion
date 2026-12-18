// C117 棱角试块 allay.builtin.cornerstone-turn 的验收测试（docs/templates/cornerstone-turn.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, SEG } from '../../packages/templates/cornerstone-turn/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/cornerstone-turn/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 1.208, 1.433, 1.017);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win);

describe('T-TPL-C117 棱角试块', () => {
  it('manifest 合法：默认参数能装载，叠加层；颜色是潜影贝的 17 种', () => {
    expect(manifest.id).toBe('allay.builtin.cornerstone-turn');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const color = defs.find((d) => d.key === 'color');
    expect(color?.type === 'enum' ? color.options.length : 0).toBe(17);
  });

  it('T-TPL-C117-1 按参考片逐帧：第 40 帧几乎只看得见顶面、在画面下半；第 100–186 帧正对镜头停在中间；第 246 帧掉出画面', () => {
    expect(pose(40).pitch).toBeCloseTo(80, 3);
    expect(540 - pose(40).y).toBeCloseTo(932, 3);
    for (const f of [124, 150, 186]) {
      expect(pose(f).pitch).toBeCloseTo(3, 3);
      expect(540 - pose(f).y).toBeCloseTo(556, 3);
    }
    expect(pose(64).yaw).toBeCloseTo(-40, 3);
    expect(540 - pose(245.9).y).toBeGreaterThan(1300);
  });

  it('T-TPL-C117-2 两个预设没有未知键；首末全空（时长改变也成立）；出现的时刻在进入段开头', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'closed']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).peek).toBe(0);
    for (const [i, h, o] of [[1.208, 1.433, 1.017], [0.2, 0.2, 0.2], [4, 12, 4]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w).visible).toBe(false);
      expect(poseAt(w.duration, w).visible).toBe(false);
    }
    expect(appearAt(win)).toBeCloseTo(timeAtRef(29, win, SEG), 9);
  });
});