// C206 物件定位签 allay.builtin.locator-tab 的验收测试（docs/templates/locator-tab.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, SEG, switchAt } from '../../packages/templates/locator-tab/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/locator-tab/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.575, 2.4, 0.15);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win);

describe('T-TPL-C206 物件定位签', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.locator-tab');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C206-1 人物和参考片逐帧一致：第 7 帧头顶在 1024、第 40 帧 360、第 71 帧 248（像素 / 1080，向下）', () => {
    expect(pose(7).phase).toBe('figure');
    expect(540 - pose(7).headTop).toBeCloseTo(1024, 1);
    expect(540 - pose(40).headTop).toBeCloseTo(360, 1);
    expect(540 - pose(71).headTop).toBeCloseTo(248, 1);
  });

  it('T-TPL-C206-2 第 72 帧切成刷怪蛋，感叹号从 70° 立到 18°；第 150 帧挪到左 20、下 36；第 188 帧淡到 0.6', () => {
    expect(pose(72).phase).toBe('egg');
    expect(pose(72).markTilt).toBeCloseTo(70, 3);
    expect(pose(90).markTilt).toBeCloseTo(18, 3);
    expect(pose(150).driftX).toBeCloseTo(-20, 3);
    expect(pose(150).driftY).toBeCloseTo(-36, 3);
    expect(pose(120).opacity).toBe(1);
    expect(pose(188).opacity).toBeCloseTo(0.6, 3);
    expect(switchAt(win)).toBeGreaterThan(appearAt(win));
  });

  it('T-TPL-C206-3 两个预设没有未知键；首末全空（时长改变也成立）', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'quick']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).hold).toBe(1.2);
    for (const [i, h, o] of [[0.575, 2.4, 0.15], [0.2, 0.5, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w).phase).toBe('none');
      expect(poseAt(w.duration, w).phase).toBe('none');
    }
  });
});