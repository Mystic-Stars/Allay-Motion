// 027 信标光柱 allay.builtin.beacon-beam 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/beacon-beam.md）。
// 画面本身（首末帧透明、剪辑点不透明、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { progress, transitionWindows } from '../../packages/templates/_lib/src/timing';
import { beaconLayout, beamIn, beamOut, coreFaces, GAME_GLOW, inPhases, scrollOffset, spinAngle, widenRadius } from '../../packages/templates/beacon-beam/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/beacon-beam/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration') throw new Error(key);
  return [p.min, p.max];
};
const STAGES = [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
] as const;
const linear = (x: number) => x;
const quadIn = (x: number) => x * x;

/** 看得见的内层在 [x − 半宽, x + 半宽] 里 */
const coreSpan = (r: number, theta: number): [number, number] => {
  const f = coreFaces(r, theta);
  return [f[0], f[2]];
};

describe('T-TPL-C027 信标光柱', () => {
  it('T-TPL-C027-1 manifest 合法，默认参数清洗后不变；转场、分组 items、三段时间线、染料色板；默认音效是信标的激活和失效', () => {
    expect(manifest.id).toBe('allay.builtin.beacon-beam');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    const color = def('color');
    expect(color.type === 'color' && color.palette).toBe('dye');
    expect(d.activateSound).toBe('minecraft:block.beacon.activate');
    expect(d.deactivateSound).toBe('minecraft:block.beacon.deactivate');
    expect(d.glow).toBe(GAME_GLOW);
  });

  it('T-TPL-C027-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C027-3 内层正方柱看得见的面：半宽在 r 到 √2·r 之间，两个面首尾相接；转 90° 回到原样', () => {
    for (let k = 0; k <= 32; k++) {
      const theta = (k / 32) * Math.PI * 2;
      const [l, m, r] = coreFaces(10, theta);
      expect(l).toBeLessThanOrEqual(m + 1e-9);
      expect(m).toBeLessThanOrEqual(r + 1e-9);
      expect(-l).toBeCloseTo(r, 9);
      expect(r).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(r).toBeLessThanOrEqual(10 * Math.SQRT2 + 1e-9);
      const next = coreFaces(10, theta + Math.PI / 2);
      expect(next[2]).toBeCloseTo(r, 9);
    }
    // 游戏里起始角 −45°：正对一条棱，两个面一样宽
    const [l, m, r] = coreFaces(10, spinAngle(0, 1));
    expect(m).toBeCloseTo(0, 9);
    expect(r).toBeCloseTo(10 * Math.SQRT2, 9);
    expect(l).toBeCloseTo(-10 * Math.SQRT2, 9);
  });

  it('T-TPL-C027-4 剪辑点：三种画幅、任意水平位置、任意转角，内层盖满画面，上下沿都在画外', () => {
    for (const [W, H] of STAGES) {
      for (const origin of [-1, -0.4, 0, 1]) {
        for (const showBeacon of [true, false]) {
          const L = beaconLayout(W, H, origin);
          for (const s of [beamIn(1, L, showBeacon, quadIn), beamOut(0, L, quadIn)]) {
            expect(s.visible).toBe(true);
            expect(s.base).toBeLessThan(-H / 2);
            expect(s.top).toBeGreaterThan(H / 2);
            for (let k = 0; k < 16; k++) {
              const [a, b] = coreSpan(s.r, (k / 16) * Math.PI);
              expect(L.x + a).toBeLessThan(-W / 2);
              expect(L.x + b).toBeGreaterThan(W / 2);
            }
          }
          // 方块离开画面
          expect(beamIn(1, L, showBeacon, quadIn).blockBottom + L.size).toBeLessThan(-H / 2);
        }
      }
    }
  });

  it('T-TPL-C027-5 首末帧：开头方块在画面下面、光柱没射出；结尾光柱缩回画面下面', () => {
    for (const [W, H] of STAGES) {
      const L = beaconLayout(W, H, 0);
      const first = beamIn(0, L, true, linear);
      expect(first.visible).toBe(false);
      expect(first.blockBottom + L.size).toBeLessThan(-H / 2);
      expect(beamIn(0, L, false, linear).visible).toBe(false);
      expect(beamOut(1, L, linear).visible).toBe(false);
    }
    const win = transitionWindows(60, 1, 0.2, 0.7);
    expect(progress(0, win.in)).toBe(0);
    expect(progress(1 / 60, win.in)).toBe(0);
    expect(progress(win.duration, win.out)).toBe(1);
    expect(progress(win.cutTime - 1 / 60, win.in)).toBe(1);
    expect(progress(win.cutTime + 1 / 60, win.out)).toBe(0);
  });

  it('T-TPL-C027-6 各段的先后：方块升起后光柱才射出；射出时是游戏里的粗细（0.2 格），变宽是几何插值、单调', () => {
    const L = beaconLayout(1920, 1080, 0);
    const ph = inPhases(true);
    expect(ph.rise[1]).toBeLessThanOrEqual(ph.shoot[0]);
    expect(ph.shoot[1]).toBeLessThanOrEqual(ph.widen[0]);
    const resting = beamIn(ph.rise[1], L, true, linear);
    expect(resting.blockBottom).toBeCloseTo(L.restBottom, 9);
    expect(resting.visible).toBe(false);
    const shot = beamIn(ph.shoot[1], L, true, linear);
    expect(shot.visible).toBe(true);
    expect(shot.r).toBeCloseTo(0.2 * L.size, 9);
    expect(shot.top).toBe(L.top);
    let prev = 0;
    for (let k = 0; k <= 20; k++) {
      const r = widenRadius(k / 20, L.r0, L.rFull);
      expect(r).toBeGreaterThan(prev);
      prev = r;
    }
    expect(widenRadius(0.5, 10, 1000)).toBeCloseTo(100, 9);
    // 退出：先收窄回原来的粗细，再熄灭
    expect(beamOut(0.6, L, linear).r).toBeCloseTo(L.r0, 9);
    expect(beamOut(0.8, L, linear).top).toBeLessThan(L.top);
  });

  it('T-TPL-C027-7 游戏时间：每刻转 2.25°、贴图滚 0.2；速度 0 时不动', () => {
    expect(spinAngle(0.05, 1) - spinAngle(0, 1)).toBeCloseTo((2.25 * Math.PI) / 180, 12);
    expect(scrollOffset(0, 1)).toBe(0);
    expect(scrollOffset(0.05, 1)).toBeCloseTo(0.8, 9);
    expect(scrollOffset(1, 0)).toBe(0);
    for (const t of [0.3, 1.7, 5.2]) {
      const v = scrollOffset(t, 1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
