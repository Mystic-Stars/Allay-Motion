// C236 里程碑陈列格 allay.builtin.milestone-shelves 的验收测试（docs/templates/milestone-shelves.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、预设和共用行组件和参考片 203 自己的格子轨迹。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { itemFit, SEG, shelfAt } from '../../packages/templates/milestone-shelves/src/layout';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SLOT_CARD_DURATIONS } from '../../packages/templates/_lib/src/slot-card';
import { ROW_SEG, slotScreenY } from '../../packages/templates/_lib/src/slot-row';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/milestone-shelves/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C236 里程碑陈列格', () => {
  it('manifest 合法：默认参数能装载；默认五格、八个格内容字段；时长默认值按参考片的三段', () => {
    expect(manifest.id).toBe('allay.builtin.milestone-shelves');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.slots).toBe(5);
    }
    expect(defs.filter((d) => /^slot\d$/.test(d.key))).toHaveLength(8);
    const ref = refDurations(ROW_SEG);
    for (const k of ['inDuration', 'hold', 'outDuration'] as const) {
      expect(defs.find((d) => d.key === k)?.default).toBeCloseTo(refDurations(SEG)[k], 10);
      expect(SLOT_CARD_DURATIONS[k]).toBeCloseTo({ inDuration: 1.242, hold: .5, outDuration: 1.317 }[k], 6);
      expect(SLOT_CARD_DURATIONS[k]).toBeCloseTo(ref[k], 2);
    }
  });

  it('T-TPL-C236-1 保留共用行的原始轨迹检查：第一格第 8 帧格心在 893、第 58 帧停稳在 539.5；后一格晚 4 帧；第 182 帧全部落出画面', () => {
    expect(slotScreenY(8, 0, 5)).toBeCloseTo(893, 6);
    expect(slotScreenY(12, 1, 5)).toBeCloseTo(893, 6);
    expect(slotScreenY(58, 0, 5)).toBeCloseTo(539.5, 6);
    expect(slotScreenY(90, 4, 5)).toBeCloseTo(539.5, 6);
    for (let i = 0; i < 5; i++) expect(slotScreenY(ROW_SEG.outEnd, i, 5) - 140).toBeGreaterThan(1080);
    // 格数变了整行仍在同样的帧数里进出完
    for (const n of [1, 3, 8]) expect(slotScreenY(ROW_SEG.outEnd, n - 1, n) - 140).toBeGreaterThan(1080);
  });

  it('T-TPL-C236-2 两个预设没有未知键，第二个改的值确实传进去', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'trophies']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    const p = applyPreset(defs, presets[1]!, { locale: 'en' });
    for (const [k, v] of Object.entries(presets[1]!.params)) expect(p[k]).toEqual(v);
  });

  it('T-TPL-C236-3 五格以实拍帧号错开，出画后的空场不分摊给动作', () => {
    const p = defaultParams(defs, { locale: 'en' });
    expect(p.motionBlur).toBe(true);
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(205);
    const at = (n: number, i: number) => shelfAt(refFrameAt(n / 60, win, SEG), i, 5, 1);
    for (let i = 0; i < 5; i++) {
      const dt = 4 * i;
      for (const [frame, y] of [[3, 381.9], [8, 297.8], [61, 180], [104, 180], [155, 263.57], [165, 391.95], [8, 297.8]] as const) {
        expect(at(frame + dt, i).y).toBeCloseTo(y, 5);
        expect(at(frame + dt, i).visible).toBe(true);
      }
      expect(at(90, i).x).toBeCloseTo(105.72 + i * 106.5);
      expect(at(166 + dt, i).y).toBeGreaterThan(360 + 46);
      for (const n of [0, 1, 183, 190, 203, 204]) expect(at(n, i).visible).toBe(false);
    }
    const slow = overlayWindows(30, .75, 6, 2);
    for (const n of [3, 74, 104, 165, 181, 203]) expect(refFrameAt(timeAtRef(n, slow, SEG), slow, SEG)).toBeCloseTo(n, 8);
  });

  it('T-TPL-C236-4 留边补偿按物品而非槽号选择，单格和八格均可完整退场', () => {
    expect(itemFit('minecraft:dragon_egg')).toEqual({ scale: 1.24, x: 0, y: -2.6 });
    expect(itemFit('minecraft:end_crystal')).toEqual({ scale: 1.09, x: -1.55, y: 0 });
    expect(itemFit('minecraft:book')).toEqual({ scale: 1, x: 0, y: 0 });
    for (const count of [1, 3, 8]) for (const scale of [.3, 1, 1.5]) {
      const at = (f: number) => shelfAt(f, count - 1, count, scale);
      expect(at(90).y).toBe(180);
      expect(at(182).y - 46 * scale).toBeGreaterThan(360);
      expect(at(183).visible).toBe(false);
    }
  });
});
