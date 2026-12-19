import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { cratePose, CUES, SEG, VIEW, windows } from '../../packages/templates/orbital-trio/src/layout';

const manifest = (() => {
  const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/orbital-trio/manifest.json'), 'utf8')));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = windows(60, defaults);

const at = (slot: number, n: number) => cratePose(slot, refFrameAt(n / 60, win, SEG), 78);

describe('T-TPL-C108 三件环行', () => {
  it('双语参数、预设与含首末端点的帧数', () => {
    expect(manifest.id).toBe('allay.builtin.orbital-trio');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 114 / 60, hold: 94 / 60, outDuration: 26 / 60, radius: 78 });
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        const params = { ...values, ...preset.params };
        expect(sanitizeParams(defs, params)).toEqual(params);
      }
    }
    expect(Array.from({ length: 3 }).map((_, i) => defaults[`item${i + 1}`])).toEqual(['minecraft:barrel','minecraft:barrel','minecraft:barrel']);
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(235);
    expect(win.duration).toBeCloseTo(234 / 60, 8);
  });

  it('T-TPL-C108-1 三次弹出、超调峰和两次左移的实际帧号', () => {
    for (const [i, first, peak, maximum] of [[0, 11, 19, 1.132], [1, 53, 63, 1.207], [2, 100, 110, 1.249]] as const) {
      expect(at(i, first - 1).scale).toBe(0);
      expect(at(i, first).scale).toBeGreaterThan(0);
      expect(at(i, peak).scale).toBeCloseTo(maximum, 3);
      expect(at(i, peak - 1).scale).toBeLessThan(maximum);
      expect(at(i, peak + 1).scale).toBeLessThan(maximum);
    }
    expect(at(0, 40).x).toBeCloseTo(329);
    expect(at(0, 56).x).toBeCloseTo(306.5);
    expect(at(0, 57).x).toBeCloseTo(291.9);
    expect(at(0, 68).x).toBeCloseTo(269.3);
    expect(at(1, 57).x).toBeCloseTo(397.5);
    expect(at(2, 100).x).toBeCloseTo(479.5);
    expect(at(0, 104).x - at(0, 68).x).toBeCloseTo(-32.4);
    expect(at(1, 104).x - at(1, 99).x).toBeCloseTo(-31.7, 1);
  });

  it('T-TPL-C108-2 透视投影和读帧尺寸，退场从右向左', () => {
    const yaw = VIEW.yaw * Math.PI / 180;
    const pitch = VIEW.pitch * Math.PI / 180;
    const z = (Math.sin(yaw) + Math.cos(yaw)) / 2;
    const y = 0.5 * Math.cos(pitch) + z * Math.sin(pitch);
    const depth = z * Math.cos(pitch) - 0.5 * Math.sin(pitch);
    const height = VIEW.edge * y * (VIEW.distance / (VIEW.distance - depth) + VIEW.distance / (VIEW.distance + depth));
    expect(Math.abs(height - 79.2)).toBeLessThan(0.5);
    expect(Math.abs(at(2, 117).scale * height - 85)).toBeLessThan(1);
    for (const [slot, x, last] of [[0, 224.5, 229], [1, 331.5, 224], [2, 441, 219]] as const) {
      expect(Math.abs(at(slot, 117).x - x)).toBeLessThan(0.7);
      expect(at(slot, last).scale).toBeCloseTo(0.03);
      expect(at(slot, last + 1).scale).toBe(0);
    }
    for (const [slot, x, scale] of [[0, 224.2, 1], [1, 330.68, 1], [2, 441, 1.068]] as const) {
      expect(at(slot, 150).x).toBeCloseTo(x, 2);
      expect(at(slot, 150).scale).toBeCloseTo(scale, 6);
    }
    for (const [slot, scale] of [0.969, 0.676, 0].entries()) expect(at(slot, 220).scale).toBeCloseTo(scale, 6);
    expect(at(0, 225).scale).toBeCloseTo(0.676, 6);
    expect(at(1, 225).scale).toBe(0);
    expect(CUES).toEqual([17, 62, 110, 220, 226, 231]);
  });

  it('T-TPL-C108-3 标记可替换，保留矿石块和宽距预设', () => {
    expect(defaults.leftMark).toBe('minecraft:bow');
    expect(defaults.rightMark).toBe('minecraft:iron_sword');
    expect(defaults.label).toBe('?');
    expect(manifest.presets?.find((p) => p.key === 'ores')?.params.item1).toBe('minecraft:diamond_ore');
    expect(manifest.presets?.find((p) => p.key === 'broad')?.params).toEqual({ radius: 108, flatten: 0.3 });
    expect(cratePose(2, 150, 108).x).toBeGreaterThan(at(2, 150).x);
  });

  it('T-TPL-C108-4 倒拖回取与变速端点', () => {
    for (const n of [52, 53, 54, 99, 100, 101, 218, 219, 220]) {
      const poses = [0, 1, 2].map((slot) => at(slot, n));
      at(0, 115);
      expect([0, 1, 2].map((slot) => at(slot, n))).toEqual(poses);
    }
    for (const [inDuration, hold, outDuration] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = windows(24, { inDuration, hold, outDuration });
      for (const t of [0, w.duration]) {
        for (const i of [0, 1, 2]) expect(cratePose(i, refFrameAt(t, w, SEG), 78).scale).toBe(0);
      }
    }
  });
});
