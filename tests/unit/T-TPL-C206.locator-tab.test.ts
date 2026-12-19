// C206 物件定位签 allay.builtin.locator-tab 的验收测试（docs/templates/locator-tab.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { appearAt, poseAt, switchAt } from '../../packages/templates/locator-tab/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/locator-tab/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const pose = (n: number) => poseAt(n / 60, win);

describe('T-TPL-C206 物件定位签', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.locator-tab');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C206-1 帧数、入场时刻与人物头顶的轨迹', () => {
    expect(frameCount(win.duration, 60)).toBe(214);
    expect(defaults.skin).toEqual({ source: 'default', model: 'wide' });
    expect(defaults.item).toBe('minecraft:ender_dragon_spawn_egg');
    expect(appearAt(win)).toBeCloseTo(7 / 60);
    expect(pose(6).phase).toBe('none');
    expect(pose(7).phase).toBe('figure');
    expect([7, 10, 40, 60, 71].map((n) => pose(n).headTop)).toEqual([345, 300, 124, 93, 87]);
    expect(pose(40).figureX).toBe(322);
  });

  it('T-TPL-C206-2 标点先转，切换帧仍在转，物体回摆并在淡出前折返', () => {
    expect(switchAt(win)).toBeCloseTo(72 / 60);
    expect([68, 69, 70, 71].map((n) => Number(pose(n).markOpacity.toFixed(2)))).toEqual([0, 0.25, 0.49, 0.72]);
    expect([71, 72, 73].map((n) => pose(n).phase)).toEqual(['figure', 'egg', 'egg']);
    expect([71, 72, 73, 90, 160].map((n) => Number(pose(n).markTilt.toFixed(1)))).toEqual([87, 74.6, 62.2, 11.8, 9.2]);
    expect(pose(72).markX).toBeCloseTo(1103);
    expect(pose(90).markY).toBeCloseTo(371);
    expect(pose(76).eggTilt).toBeCloseTo(-3.1);
    expect(pose(80).eggTilt).toBeCloseTo(1.67);
    expect(pose(90).eggY).toBeCloseTo(176.5);
    expect(pose(165).eggY).toBeCloseTo(188);
    expect(pose(191).eggY).toBeCloseTo(184);
    expect(pose(120).opacity).toBe(1);
    expect(pose(188).opacity).toBeCloseTo(0.717);
    expect(pose(191).opacity).toBeCloseTo(0.188);
    expect(pose(192).phase).toBe('none');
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

  it('T-TPL-C206-4 短停留的提示音与切换同步，乱序重取可复现', () => {
    const quick = overlayWindows(60, 40 / 60, 1.2, 29 / 60);
    expect(switchAt(quick)).toBeCloseTo(56 / 60);
    expect(poseAt(55 / 60, quick).phase).toBe('figure');
    expect(poseAt(56 / 60, quick).phase).toBe('egg');
    const before = pose(71);
    expect(pose(213).markOpacity).toBe(0);
    expect(pose(71)).toEqual(before);
  });
});
