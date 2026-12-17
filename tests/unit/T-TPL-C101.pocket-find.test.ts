// C101 掌心拾获 allay.builtin.pocket-find 的验收测试（docs/templates/pocket-find.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
// 节奏的期望值来自参考片按帧号逐帧量出的包围盒（docs/decisions.md“ccleaf-234 任务包的三张样板”）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { driftOffset, fromRef, popScale, popStart, refFrame } from '../../packages/templates/pocket-find/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/pocket-find/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 0.467, 2.533, 0.35);
const at = (frame: number) => fromRef(frame, win);

describe('T-TPL-C101 掌心拾获', () => {
  it('manifest 合法：默认参数能装载，默认是原版试炼密室的房间，三段时间轴，约 3.35 s', () => {
    expect(manifest.id).toBe('allay.builtin.pocket-find');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(d.structure).toBe('minecraft:trial_chambers/chamber/chamber_4');
    expect(ALLOWED_SOUNDS.has(d.sound!)).toBe(true);
    expect(win.duration).toBeCloseTo(3.35, 2);
  });

  it('T-TPL-C101-1 缩放和参考片逐帧一致：第 6 帧冒出、第 10 帧 0.79、第 14–19 帧 1.096、第 28 帧原大；第 187–192 帧 1.096、第 196 帧 0.59、第 200 帧不见', () => {
    expect(popScale(at(5), win, 0.096)).toBe(0);
    expect(popScale(at(6), win, 0.096)).toBeGreaterThan(0);
    expect(popScale(at(10), win, 0.096)).toBeCloseTo(0.79, 2);
    expect(popScale(at(16), win, 0.096)).toBeCloseTo(1.096, 3);
    expect(popScale(at(28), win, 0.096)).toBeCloseTo(1, 3);
    expect(popScale(at(100), win, 0.096)).toBe(1);
    expect(popScale(at(190), win, 0.096)).toBeCloseTo(1.096, 3);
    expect(popScale(at(196), win, 0.096)).toBeCloseTo(0.591, 2);
    expect(popScale(win.out.end, win, 0.096)).toBe(0);
    // 回弹按 overshoot 伸缩：0 时不冲过头
    expect(popScale(at(16), win, 0)).toBe(1);
    expect(refFrame(at(123), win)).toBeCloseTo(123, 6);
  });

  it('T-TPL-C101-2 漂移只在小范围里：左不超过 8、下不超过 20 设计单位，第 112 帧前后最远，首尾为 0', () => {
    let maxX = 0;
    let maxY = 0;
    for (let t = 0; t <= win.duration; t += 1 / 120) {
      const d = driftOffset(t, win, 1);
      maxX = Math.max(maxX, Math.abs(d.x));
      maxY = Math.max(maxY, Math.abs(d.y));
      expect(d.x).toBeLessThanOrEqual(0);
      expect(d.y).toBeLessThanOrEqual(0);
    }
    expect(maxX).toBeLessThanOrEqual(8);
    expect(maxY).toBeLessThanOrEqual(20);
    expect(driftOffset(at(112.5), win, 1).y).toBeCloseTo(-20, 1);
    expect(driftOffset(at(30), win, 1)).toEqual({ x: 0, y: 0 });
    expect(driftOffset(at(112.5), win, 0)).toEqual({ x: 0, y: 0 });
  });

  it('T-TPL-C101-3 两个预设：平原小屋换结构、不剖开，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((p) => p.key)).toEqual(['standard', 'small-house']);
    const keys = new Set(defs.map((p) => p.key));
    for (const p of presets) for (const k of Object.keys(p.params)) expect(keys.has(k)).toBe(true);
    const house = applyPreset(defs, presets[1]!, { locale: 'en' });
    expect([house.structure, house.cutNearWalls, house.cutTop]).toEqual(['minecraft:village/plains/houses/plains_small_house_1', false, 0]);
  });

  it('T-TPL-C101-4 弹出前一帧、当帧、后一帧（60 fps）：先取别的时刻再回取，结果一致；时长改变时仍首末全空', () => {
    const p = popStart(win);
    const ts = [p - 1 / 60, p, p + 1 / 60, at(10)];
    const first = ts.map((t) => popScale(t, win, 0.096));
    popScale(2.5, win, 0.096);
    expect(ts.map((t) => popScale(t, win, 0.096))).toEqual(first);
    for (const [i, h, o] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(popScale(0, w, 0.096)).toBe(0);
      expect(popScale(w.duration, w, 0.096)).toBe(0);
    }
  });
});
