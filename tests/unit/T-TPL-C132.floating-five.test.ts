import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { FLIGHTS, UNIT, rowPose, rowUnit } from '../../packages/templates/floating-five/src/layout';

const result = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/floating-five/manifest.json'), 'utf8')));
if (!result.ok) throw new Error(JSON.stringify(result));
const manifest = result.manifest;
const defs = manifest.params ?? [];
const params = defaultParams(defs, { locale: 'zh-CN' });
const win = overlayWindows(60, Number(params.inDuration), Number(params.hold), Number(params.outDuration));

const pose = (i: number, f: number) => rowPose(i, f / 60, win, Number(params.bob), Number(params.step));

describe('T-TPL-C132 五点悬浮列', () => {
  it('清单、双语参数、预设和含首尾的实际帧数', () => {
    expect(manifest.id).toBe('allay.builtin.floating-five');
    expect(manifest.category).toBe('overlay');
    expect(params).toMatchObject({ inDuration: 23 / 60, hold: 12 / 60, outDuration: 90 / 60, bob: 9, step: 48 });
    expect(frameCount(win.duration, 60)).toBe(126);
    for (const locale of ['zh-CN', 'en'] as const) {
      const defaults = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, defaults)).toEqual(defaults);
      for (const preset of manifest.presets ?? []) {
        const selected = { ...defaults, ...preset.params };
        expect(sanitizeParams(defs, selected)).toEqual(selected);
      }
    }
  });

  it('T-TPL-C132-1 第 1、4、7、9、11 帧冒出，回落到相同的纹素间距', () => {
    expect(FLIGHTS.map((_, i) => params[`item${i + 1}`])).toEqual([
      'minecraft:enchanted_book', 'minecraft:ender_eye', 'minecraft:emerald', 'minecraft:diamond', 'minecraft:dragon_breath',
    ]);
    for (const [i, n] of [1, 4, 7, 9, 11].entries()) {
      expect(pose(i, n - 1).scale).toBe(0);
      expect(pose(i, n).scale).toBeGreaterThan(0);
      expect(pose(i, n + 1).scale).toBeGreaterThan(pose(i, n).scale);
      expect(pose(i, n + 7).scale).toBeGreaterThan(pose(i, n + 6).scale);
      expect(pose(i, n + 7).scale).toBeGreaterThan(pose(i, n + 8).scale);
      expect(pose(i, 30).scale).toBeCloseTo(1, 6);
      expect(pose(i, 30).y).toBeCloseTo(184.2, 1);
    }
    expect(UNIT).toBeCloseTo(87.4, 1);
    expect(FLIGHTS.map((_, i) => pose(i, 30).x)).toEqual([145.9, 232.6, 319.8, 407, 494.2]);
  });

  it('T-TPL-C132-2 乱序回取时保持加速下落、交叠和尾部空场', () => {
    const before = pose(4, 73);
    expect(pose(0, 98).x).toBeCloseTo(328.3);
    expect(pose(0, 98).y).toBeCloseTo(295.6);
    expect(pose(0, 98).scale).toBeCloseTo(1.227);
    expect(pose(2, 69).y).toBeGreaterThan(pose(3, 69).y);
    expect(pose(1, 69).y).toBeGreaterThan(pose(0, 69).y);
    expect(before.y).toBeCloseTo(297.7);
    expect(before.x).toBeCloseTo(413.4);
    expect(pose(4, 73)).toEqual(before);
    expect(pose(0, 104).y).toBeGreaterThan(400);
    // 轨迹越过下沿后才隐藏，不能仅凭越界的中心坐标认定已经隐藏。
    for (const [i, off] of [105, 101, 89, 90, 82].entries()) {
      expect(pose(i, off - 1).scale, `第 ${i + 1} 件末帧`).toBeGreaterThan(0);
      expect(pose(i, off).scale, `第 ${i + 1} 件消失`).toBe(0);
      expect(pose(i, off + 1).scale).toBe(0);
    }
    expect(pose(4, 75).x).toBeCloseTo(384.5);
    expect(pose(4, 75).y).toBeCloseTo(324.4);
    expect(pose(0, 81).scale).toBeCloseTo(1.18, 6);
    for (let f = 105; f < 126; f++) {
      for (let i = 0; i < 5; i++) expect(pose(i, f).scale).toBe(0);
    }
  });

  it('T-TPL-C132-3 齐整藏品固定弹出高度，三种画幅下整排都能入画', () => {
    expect(manifest.presets?.[1]?.params).toEqual({ bob: 0, step: 58 });
    const still = rowPose(0, 8 / 60, win, 0, 58);
    expect(still.y).toBeCloseTo(184.2);
    expect(still.x).toBeLessThan(pose(0, 8).x);
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const k = rowUnit(w, h, 58, 1);
      expect((320 - still.x + still.scale * UNIT / 2) * k).toBeLessThan(w / 2);
    }
  });

  it('T-TPL-C132-4 改时长与帧率保留快门首尾余量', () => {
    for (const fps of [24, 30, 60]) {
      for (const duration of [0.2, 3]) {
        const w = overlayWindows(fps, duration, duration, duration);
        for (let i = 0; i < 5; i++) {
          for (const t of [0, 0.5 / fps, w.duration - 0.5 / fps, w.duration]) expect(rowPose(i, t, w, 9, 48).scale).toBe(0);
        }
      }
    }
  });
});
