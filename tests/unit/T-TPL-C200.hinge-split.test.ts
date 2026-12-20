// C200 两半断件 allay.builtin.hinge-split 的验收测试（docs/templates/hinge-split.md），也测共用的 _lib/src/split-item.ts 的裂缝插值。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的升起、断开和落下。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { crackU } from '../../packages/templates/_lib/src/split-item';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { frameCount } from '../../packages/engine/src/frames';
import { BREAK_FRAME, CRACK, HALVES, LAST_TRACE, pieceAt, SEG, softnessAt, SPLIT_FRAME, WHOLE } from '../../packages/templates/hinge-split/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/hinge-split/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C200 两半断件', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.hinge-split');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C200-1 从画面下边升上来（第 3.5 帧整件在画面外），减速停在正中（第 50 帧起离正中不到 12 像素）', () => {
    expect(lerpKeys(WHOLE.y, 3.5) - 540 * (360 / 1080)).toBeGreaterThan(1080);
    for (const f of [50, 60, 66]) expect(Math.abs(lerpKeys(WHOLE.y, f) - 540)).toBeLessThan(12);
    // 越升越慢
    const v = (f: number) => lerpKeys(WHOLE.y, f) - lerpKeys(WHOLE.y, f + 3);
    expect(v(8)).toBeGreaterThan(v(20));
    expect(v(20)).toBeGreaterThan(v(40));
  });

  it('T-TPL-C200-2 第 67 帧合拢后断开：两半从整件的位置出发，左半往左、右半往右，都差不多是直的，左半横向变窄', () => {
    expect(SPLIT_FRAME).toBeGreaterThan(SEG.inEnd);
    for (const k of [HALVES.left, HALVES.right]) {
      expect(lerpKeys(k.x, SPLIT_FRAME)).toBeCloseTo(WHOLE.x, 0);
      expect(Math.abs(lerpKeys(k.y, SPLIT_FRAME) - lerpKeys(WHOLE.y, SEG.inEnd))).toBeLessThan(10);
    }
    expect(lerpKeys(HALVES.left.x, 100)).toBeLessThan(WHOLE.x - 10);
    expect(lerpKeys(HALVES.right.x, 100)).toBeGreaterThan(WHOLE.x + 50);
    // 独立自转分量，左右反向的张角由 pieceAt 叠加后另测
    expect(lerpKeys(HALVES.left.tilt, 90)).toBe(0);
    expect(lerpKeys(HALVES.right.tilt, 90)).toBeGreaterThan(0);
    expect(lerpKeys(HALVES.right.tilt, 111)).toBeGreaterThan(lerpKeys(HALVES.right.tilt, 90));
    expect(lerpKeys(HALVES.right.tilt, 111)).toBeLessThan(2);
    expect(lerpKeys(HALVES.left.squash, 90)).toBeLessThan(1);
    expect(lerpKeys(HALVES.right.squash, 90)).toBe(1);
  });

  it('T-TPL-C200-3 两半越落越快，最后一帧落出画面下边', () => {
    for (const k of [HALVES.left, HALVES.right]) {
      const v = (f: number) => lerpKeys(k.y, f + 4) - lerpKeys(k.y, f);
      expect(v(100)).toBeGreaterThan(v(85));
      expect(v(112)).toBeGreaterThan(v(100));
      expect(lerpKeys(k.y, SEG.outEnd) - 540 * (360 / 1080)).toBeGreaterThan(1080);
    }
  });

  it('T-TPL-C200-4 裂缝从上到下穿过物品，来回折；参考片帧号和时刻互逆（时长改变也成立）', () => {
    expect(CRACK[0]![1]).toBe(0);
    expect(CRACK[CRACK.length - 1]![1]).toBe(1);
    for (let i = 1; i < CRACK.length; i++) expect(CRACK[i]![1]).toBeGreaterThan(CRACK[i - 1]![1]);
    // 按参考片第 84 帧两半的断口量：上面一段略往左，一下子折到左边，长斜线到右边，短短折回，再斜到右下
    expect(crackU(CRACK, 0.21)).toBeLessThan(crackU(CRACK, 0));
    expect(crackU(CRACK, 0.27)).toBeLessThan(crackU(CRACK, 0.21) - 0.1);
    expect(crackU(CRACK, 0.61)).toBeGreaterThan(crackU(CRACK, 0.27) + 0.2);
    expect(crackU(CRACK, 0.7)).toBeLessThan(crackU(CRACK, 0.61) - 0.1);
    expect(crackU(CRACK, 1)).toBeGreaterThan(crackU(CRACK, 0.7) + 0.1);
    for (const [i, h, o] of [[0.792, 0.317, 0.908], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, SPLIT_FRAME, 100]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });

  it('T-TPL-C200-5 完整 146 帧，撞击前后按解码帧号取样，片尾空场不拉长下落', () => {
    const d = defaultParams(defs, { locale: 'en' });
    const w = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(frameCount(w.duration, 60)).toBe(146);
    for (let f = 1; f <= 144; f++) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 9);
    expect(timeAtRef(BREAK_FRAME, w, SEG) * 60).toBeCloseTo(68, 9);
    expect(LAST_TRACE).toBe(121);
    expect(lerpKeys(WHOLE.y, 4) / 3 - 52.5).toBeCloseTo(349.17, 1);
    expect(lerpKeys(WHOLE.y, 66)).toBe(540);
    const gap = (f: number) => (pieceAt('right', f).x - pieceAt('left', f).x) / 3;
    expect(gap(67)).toBe(0);
    expect(gap(68)).toBeCloseTo(4.27, 1);
    expect(gap(69)).toBeCloseTo(12.5, 1);
    expect(gap(84)).toBeCloseTo(47.03, 1);
    expect(pieceAt('left', 78).y).toBeGreaterThan(pieceAt('left', 79).y + 15);
    expect(pieceAt('left', 90).tilt).toBeCloseTo(-1.83, 2);
    expect(pieceAt('right', 111).tilt).toBeCloseTo(6.2, 2);
    expect(softnessAt(68)).toBeGreaterThan(softnessAt(67) * 8);
    for (const side of ['left', 'right'] as const) expect(pieceAt(side, 122).y - 180).toBeGreaterThan(1080);
  });
});
