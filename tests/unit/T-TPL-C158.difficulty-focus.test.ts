import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { focusAt, SEG, SOUNDS, stateAt } from '../../packages/templates/difficulty-focus/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/difficulty-focus/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C158 难度焦点', () => {
  it('T-TPL-C158-1 亮框不依赖字色，早于改字', () => {
    expect([55, 56, 57, 98, 99, 100, 56].map((f) => stateAt(f).hover)).toEqual([false, true, true, true, false, false, true]);
    expect(d.option2).toBe('Easy');
    expect(d.option3).toBe('Hardcore');
  });
  it('T-TPL-C158-2 单按钮撤框换字，指针随按压缩小，之后淡出', () => {
    expect(stateAt(98)).toEqual({ hover: true, changed: false });
    expect(stateAt(99)).toEqual({ hover: false, changed: true });
    expect(focusAt(99).width).toBeLessThan(focusAt(98).width);
    expect(focusAt(99).pointer.scale).toBeLessThan(focusAt(100).pointer.scale);
    expect(focusAt(105).pointer.alpha).toBeCloseTo(0.22);
    expect(focusAt(108).pointer.alpha).toBe(0);
    expect(SOUNDS).toEqual([4, 100, 162]);
  });
  it('T-TPL-C158-3 末档聚焦加粗轮廓，不压缩文字', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ focus: 3, lineWidth: 5 });
      expect(takes[2]).toMatchObject({ showCursor: false, sound: null, moveSound: null });
    }
  });
  it('T-TPL-C158-4 文字晚于底板出现，缩放过冲，跳时复现事件相邻帧', () => {
    expect(win.duration * 60).toBeCloseTo(175);
    expect(focusAt(4).width).toBeGreaterThan(0);
    expect(focusAt(4).label).toBe(0);
    expect(focusAt(5).label).toBeGreaterThan(0);
    expect(focusAt(18).width).toBeGreaterThan(focusAt(38).width);
    const alt = overlayWindows(30, 0.8, 3, 0.2);
    for (const f of [47, 48, 49, 55, 56, 57, 98, 99, 100, 107, 108, 109, 99]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
  });
});
