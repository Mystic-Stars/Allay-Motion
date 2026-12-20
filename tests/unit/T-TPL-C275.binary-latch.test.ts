import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { enabledAt, latchAt, plateVisible, SEG } from '../../packages/templates/binary-latch/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/binary-latch/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });

describe('T-TPL-C275 双态拨扣', () => {
  it('T-TPL-C275-1 初态为开时反向移动，最终关闭', () => {
    for (const travel of [24, 44, 70]) for (const f of [8, 27, 30, 32, 33, 34, 35, 41, 46, 100]) {
      const off = latchAt(f, false, travel), on = latchAt(f, true, travel);
      expect(off.knob + on.knob).toBeCloseTo(off.distance);
      expect(enabledAt(f, true)).toBe(f < 34);
      expect(on.knob > on.distance / 2).toBe(enabledAt(f, true));
    }
  });
  it('T-TPL-C275-2 无点击输入也能跳回原位置和原文字', () => {
    const saved = latchAt(32, false, 44);
    expect(latchAt(88, false, 44).knob).toBeCloseTo(36.96);
    expect(latchAt(32, false, 44)).toEqual(saved);
    expect([33, 34, 35, 33].map((f) => enabledAt(f, false))).toEqual([false, true, true, false]);
  });
  it('T-TPL-C275-3 从开到关及短行程预设通过双语校验', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]!.initial).toBe('on');
      expect(takes[2]!.travel).toBe(24);
    }
  });
  it('T-TPL-C275-4 出入与切换边界可按段变速', () => {
    const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(win.duration * 60).toBeCloseTo(167);
    const alt = overlayWindows(30, 1, 3, 0.25);
    for (const f of [2, 3, 4, 33, 34, 35, 153, 154, 155, 34]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    expect(latchAt(153, false, 44).scale).toBeGreaterThan(0);
    expect(latchAt(154, false, 44).scale).toBe(0);
  });
});

it('T-TPL-C275-5 空帧不漏快门残影，拨扣和板宽对应实测', () => {
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  for (let i = 167; i >= 0; i--) {
    const frame = refFrameAt(i / 60, win, SEG);
    expect(plateVisible(frame)).toBe(i >= 3 && i <= 153);
  }
  for (const [f, width] of [[9, 208], [34, 291], [142, 231], [148, 179], [152, 89]] as const) {
    expect(latchAt(f, false, 44).scale * 295).toBeCloseTo(width);
  }
  expect(latchAt(33, false, 44).knob).toBeCloseTo(17.22336);
  expect(latchAt(34, false, 44).knob).toBeCloseTo(23.87616);
});
