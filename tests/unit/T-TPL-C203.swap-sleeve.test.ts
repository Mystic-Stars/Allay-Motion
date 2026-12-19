import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { frameWindows, SEG, swapState, unitSize } from '../../packages/templates/swap-sleeve/src/layout';
import { FRAME_ID, portalGrid } from '../../packages/templates/swap-sleeve/src/portal';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/swap-sleeve/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });

const win = frameWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const at = (n: number) => swapState(refFrameAt(n / 60, win, SEG));

describe('T-TPL-C203 换物套筒', () => {
  it('T-TPL-C203-1 同一原版框架在四边朝内，换物时从三颗眼补到十二颗', () => {
    expect(manifest.id).toBe('allay.builtin.swap-sleeve');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 77 / 60, hold: 15 / 60, outDuration: 21 / 60 });
    expect(win.in.start * 60).toBeCloseTo(0.5, 8);
    expect(win.out.end * 60).toBeCloseTo(112, 8);
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, params)).toEqual(params);
      expect(params.before).toBe('minecraft:end_portal_frame');
      expect(params.after).toBe(params.before);
    }
    for (const active of [false, true]) {
      const grid = portalGrid(active);
      const states = Array.from(grid.blocks, (index) => grid.palette[index]);
      expect(grid.size).toEqual([5, 1, 5]);
      expect(states.filter((state) => state?.startsWith(FRAME_ID))).toHaveLength(12);
      expect(states.flatMap((state, index) => state?.includes('eye=true') ? [index] : [])).toEqual(
        active ? [1, 2, 3, 5, 9, 10, 14, 15, 19, 21, 22, 23] : [1, 5, 21],
      );
      for (let i = 1; i <= 3; i++) {
        expect(states[i]).toContain('facing=south');
        expect(states[20 + i]).toContain('facing=north');
        expect(states[5 * i]).toContain('facing=east');
        expect(states[5 * i + 4]).toContain('facing=west');
      }
    }
  });

  it('T-TPL-C203-2 首尾留白，48 帧仍有门洞，49 帧整座亮起，360° 快门也只采到一个状态', () => {
    expect(frameCount(win.duration, 60)).toBe(114);
    expect(at(0).scale).toBe(0);
    expect(at(1).scale).toBeCloseTo(0.055, 4);
    expect(swapState(48.499).which).toBe('before');
    expect(swapState(48.5).which).toBe('after');
    expect(at(48.5).scale).toBeCloseTo(0.99335, 6);
    expect(Math.abs(at(48.501).scale - at(48.499).scale)).toBeLessThan(0.0001);
    for (const n of [48, 49, 50]) {
      for (const t of subframeTimes(n / 60, 16, 360, 60, win.duration)) {
        expect(swapState(refFrameAt(t, win, SEG)).which).toBe(n === 48 ? 'before' : 'after');
      }
    }
    expect(at(110).scale).toBeCloseTo(0.0641, 4);
    for (const n of [111, 112, 113]) expect(at(n).scale).toBe(0);
  });

  it('T-TPL-C203-3 两个预设可清洗，三画幅保持投影比例，改时长保持帧与事件互逆', () => {
    const presets = manifest.presets ?? [];
    expect(presets).toHaveLength(2);
    for (const preset of presets) {
      const params = { ...defaults, ...preset.params };
      expect(sanitizeParams(defs, params)).toEqual(params);
    }
    expect(presets[1]?.params).toMatchObject({ before: 'minecraft:iron_ingot', after: 'minecraft:diamond' });
    for (const [width, height] of [[640, 360], [360, 640], [360, 360]] as const) {
      const span = unitSize(width, height) * 4 * Math.SQRT2;
      if (width === 640) expect(span).toBeCloseTo(282);
      expect(span * at(50).scale).toBeLessThan(width - 32);
    }
    for (const fps of [24, 30, 60]) {
      for (const duration of [0.1, 3]) {
        const w = frameWindows(fps, duration, 0.1, duration);
        for (const f of [10, 49, 60, 86, 100]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
        for (const edge of [0, w.duration]) {
          for (const t of subframeTimes(edge, 16, 360, fps, w.duration)) expect(swapState(refFrameAt(t, w, SEG)).scale).toBe(0);
        }
      }
    }
  });

  it('T-TPL-C203-4 偏转峰值、尺寸峰值与回弹低点分帧出现，乱序回取一致', () => {
    const samples = [48, 49, 50].map(at);
    expect(at(14).scale - at(10).scale).toBeGreaterThan(at(42).scale - at(30).scale);
    expect(at(48).scale - at(46).scale).toBeGreaterThan(at(44).scale - at(42).scale);
    expect(at(48).scale).toBeCloseTo(0.9838, 4);
    expect(at(12).scale).toBeCloseTo(0.4239, 4);
    expect(at(39).scale).toBeCloseTo(0.7899, 4);
    expect(at(42).scale).toBeCloseTo(0.7987, 4);
    expect(at(48).roll).toBeCloseTo(1.848, 3);
    expect(at(49).scale).toBeCloseTo(1.0029, 4);
    expect(at(49).scale - at(48).scale).toBeLessThan(0.03);
    expect(at(49).roll).toBeCloseTo(1.983, 3);
    expect(at(49).roll).toBeGreaterThan(at(50).roll);
    expect(at(50).scale).toBeCloseTo(1.0043, 4);
    expect(at(50).scale).toBeGreaterThan(at(49).scale);
    expect(at(56).scale).toBeCloseTo(0.9613, 4);
    expect(at(56).scale).toBeLessThan(Math.min(at(55).scale, at(57).scale));
    expect(at(80).scale).toBeCloseTo(1, 5);
    expect(at(102).scale).toBeCloseTo(0.6694, 4);
    expect(at(92).scale).toBeCloseTo(1.0013, 4);
    expect(at(103).scale).toBeCloseTo(0.5517, 4);
    expect(at(98).scale - at(102).scale).toBeGreaterThan(at(93).scale - at(97).scale);
    for (let n = 92; n <= 110; n++) expect(at(n + 1).scale).toBeLessThan(at(n).scale);
    expect([48, 49, 50].map(at)).toEqual(samples);
  });
});
