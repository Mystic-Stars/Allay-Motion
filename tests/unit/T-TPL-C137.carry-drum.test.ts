import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { panelLayout, poseAt, readingAt, revealAt, SEG } from '../../packages/templates/carry-drum/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/carry-drum/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const linear = (p: number) => p;
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const sequence = (a: number, b: number) => Array.from({ length: 144 }, (_, n) => readingAt(frame(n), a, b, linear));

describe('T-TPL-C137 进位滚轮', () => {
  it('T-TPL-C137-1 98 到 105 经过 99 和 100，前缀按最大位数排一次', () => {
    const values = sequence(98, 105);
    expect([...new Set(values)]).toEqual([98, 99, 100, 101, 102, 103, 104, 105]);
    const box = panelLayout(425, 175, 128);
    expect(box.prefixX + 128 + 36).toBe(box.digitsX - 425 / 2);
    expect(panelLayout(425, 175, 0)).toMatchObject({ width: 625, digitsX: 0 });
  });

  it('T-TPL-C137-2 倒数单调且精确，相同端点保持不变', () => {
    const down = sequence(103, 97);
    expect(down.every((n, i) => i === 0 || n <= down[i - 1]!)).toBe(true);
    expect(down.at(-1)).toBe(97);
    expect(new Set(sequence(7, 7))).toEqual(new Set([7]));
    expect(readingAt(86, 0, 9999, linear)).toBe(9999);
  });

  it('T-TPL-C137-3 双语预设可加载，借位和跨百预设读数不同', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'borrow-down', 'cross-hundred']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes.map((p) => [p.start, p.end])).toEqual([[0, 100], [103, 97], [98, 105]]);
      expect(takes[1]?.prefix).toBe(locale === 'en' ? 'Found' : '收集');
    }
  });

  it('T-TPL-C137-4 逐位换字，子帧和回跳不改变指定帧的读数', () => {
    const state = (n: number) => readingAt(frame(n), Number(defaults.start), Number(defaults.end), linear);
    const events = [8, 43, 52, 60, 69, 78, 86];
    expect(events.map((f) => [state(f - 1), state(f), state(f + 1)])).toEqual([
      [9, 10, 11], [49, 50, 51], [59, 61, 62], [69, 70, 71], [79, 80, 81], [89, 91, 92], [99, 100, 100],
    ]);
    for (const f of events.reverse()) {
      expect(state(f - 0.49)).toBe(state(f + 0.49));
      expect(timeAtRef(frame(f), win, SEG)).toBeCloseTo(f / 60);
    }
    expect(revealAt(8, 1)).toBeLessThan(revealAt(8, 0));
    expect(revealAt(18, 1)).toBeGreaterThan(1);
    expect(poseAt(143).alpha).toBe(1);
    expect(poseAt(148).alpha).toBeGreaterThan(0);
    for (const f of [0, 149, 162]) expect(poseAt(f).alpha).toBe(0);
    expect(win.duration * 60).toBeCloseTo(162);
  });
});
