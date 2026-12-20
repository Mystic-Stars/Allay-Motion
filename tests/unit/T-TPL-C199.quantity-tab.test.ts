// C199 数量角签 allay.builtin.quantity-tab 的验收测试（docs/templates/quantity-tab.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和按参考片帧号的节奏、读数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { BOX_HEIGHT, BOX_SIDE, FACE_GAIN, FONT_PX, LABEL_TOP, labelLeft, LID_EDGE, poseAt, quantityText, radialSpread } from '../../packages/templates/quantity-tab/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/quantity-tab/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const at = (f: number) => f / 60;
const pose = (f: number) => poseAt(at(f), win, 1, 64, 0.13);

describe('T-TPL-C199 数量角签', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.quantity-tab');
    expect(frameCount(win.duration, 60)).toBe(138);
    expect(defaults.item).toBe('minecraft:purple_shulker_box');
    expect(defaults.font).toMatchObject({ family: 'minecraft:default', shadow: true });
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
  });

  it('T-TPL-C199-1 读数和参考片逐帧一致：第 22 帧以前 ×1，第 25 帧 ×4、第 37 帧 ×18、第 58 帧 ×41、第 79 帧起 ×64', () => {
    const read = (f: number) => quantityText(pose(f).value);
    expect([read(10), read(25), read(28), read(37), read(58), read(79), read(100)]).toEqual(['x1', 'x4', 'x8', 'x18', 'x41', 'x64', 'x64']);
  });

  it('T-TPL-C199-2 第 1 帧显形，两次峰值之间整组放大，右下角随盒身运动', () => {
    expect([0.5, 1, 10, 11, 12, 22, 60, 84, 120, 126, 133, 134].map((n) => Number(pose(n).scale.toFixed(3))))
      .toEqual([0, 0.158, 1.126, 1.13, 1.129, 1, 1.063, 1.22, 1.33, 0.692, 0.039, 0]);
    expect(poseAt(at(12), win, 1, 64, 0).scale).toBe(1);
    expect(pose(84).scale * BOX_SIDE * Math.SQRT2 / 3).toBeCloseTo(141, 0);
    expect([12, 18, 30].map((cols) => Math.round(320 + labelLeft(cols * FONT_PX) / 3))).toEqual([349, 339, 339]);
    expect(180 - LABEL_TOP * pose(84).scale / 3).toBeCloseTo(223, 0);
  });

  it('T-TPL-C199-3 两个预设：一组钻石只换物品和读数，没有未知键；往下数也行', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'diamonds']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:diamond');
    expect(poseAt(at(100), win, 64, 1, 0.13).value).toBe(1);
    for (const n of [0, 9999]) expect(quantityText(poseAt(at(45), win, n, n, 0.13).value)).toBe('x' + n);
  });

  it('T-TPL-C199-4 首末全空（时长改变也成立）', () => {
    expect([22, 23, 24, 26, 27, 29, 30, 31, 56, 60, 78, 79, 80, 30].map((n) => pose(n).value))
      .toEqual([1, 2, 3, 5, 7, 9, 10, 11, 39, 43, 63, 64, 64, 10]);
    for (const [i, h, o] of [[0.375, 1.467, 0.417], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 1, 64, 0.13).scale).toBe(0);
      expect(poseAt(w.duration, w, 1, 64, 0.13).scale).toBe(0);
    }
  });

  it('T-TPL-C199-5 稳定段盒高及三面补光，读数换位不产生径向拖影', () => {
    const height = (BOX_HEIGHT * Math.cos(Math.PI / 6) + BOX_SIDE * Math.SQRT1_2) * pose(84).scale / 3;
    expect(Math.abs(height - 154)).toBeLessThan(1);
    expect(180 - LID_EDGE * pose(84).scale / 3).toBeCloseTo(173, 0);
    expect(FACE_GAIN.left[2]).toBeGreaterThan(FACE_GAIN.right[2]);
    expect(FACE_GAIN.top[2]).toBeGreaterThan(FACE_GAIN.top[0]);
    for (let f = 22; f <= 79; f++) expect(radialSpread(at(f), win)).toBe(0);
    expect(radialSpread(at(126), win)).toBeGreaterThan(radialSpread(at(124), win) * 4);
    expect(radialSpread(at(126), win)).toBeCloseTo(0.175, 4);
    expect(radialSpread(win.duration, win)).toBe(0);
    expect(radialSpread(at(84), win)).toBe(0);
  });
});
