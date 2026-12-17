import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { glyphAt, heading, SEG, starts } from '../../packages/templates/objective-prefix/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/objective-prefix/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C316 目标前缀', () => {
  it('T-TPL-C316-1 任一边为空不追加冒号，已有全角冒号不重复', () => {
    expect(heading('目标：', '  ', true)).toBe('目标');
    expect(heading('', 'Run', true)).toBe('');
    expect(heading('Goal', 'Run', true)).toBe('Goal:');
    expect(heading('目标：', '走', true)).toBe('目标：');
  });
  it('T-TPL-C316-2 长句压缩字距时间，进入结束前全部回落', () => {
    const long = starts('山'.repeat(120), 0.08, true);
    expect(long[1]!.start - long[0]!.start).toBeLessThan(0.08 * 60);
    expect(long.at(-1)!.start).toBeCloseTo(34);
    expect(glyphAt(50, long.at(-1)!.start, true).y).toBeCloseTo(1);
    expect(starts('é\n👩‍🔧', 0.04, true).map((s) => s.start)).toEqual([10, 12.4, 12.4]);
    expect(win.out.start - win.in.end).toBeGreaterThanOrEqual(0.6);
  });
  it('T-TPL-C316-3 快写时第三字更早弹起，停留后两者一样', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]?.charStep).toBe(0.015);
      const sample = (f: number) => takes.slice(0, 2).map((take) => glyphAt(f, starts(String(take.action), Number(take.charStep), true)[2]!.start, true).y);
      expect(sample(13)[0]).toBe(0);
      expect(sample(13)[1]).toBeGreaterThan(0);
      expect(sample(130)).toEqual([1, 1]);
      expect(sample(334)).toEqual([0, 0]);
    }
  });
  it('T-TPL-C316-4 正文比标题早收完，进退场可反向跳转', () => {
    expect(win.duration * 60).toBeCloseTo(334);
    const at = (f: number, second: boolean) => glyphAt(refFrameAt(f / 60, win, SEG), second ? 10 : 0, second);
    expect(at(314, true).x).toBeCloseTo(167 / 160);
    expect(at(316, false).x).toBeCloseTo(207 / 194);
    for (const [second, end] of [[true, 324], [false, 329]] as const) {
      expect(at(end - 1, second).x).toBeGreaterThan(0);
      expect(at(end, second).x).toBeCloseTo(0);
      expect(at(end + 1, second).x).toBe(0);
      const alt = overlayWindows(30, 0.4, 1, 0.8);
      for (const f of [10, 11, 12, 317, 318, 319, end, 11]) expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
  });
});
