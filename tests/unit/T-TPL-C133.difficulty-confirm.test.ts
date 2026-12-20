import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { confirmAt, confirmCaption, SEG, SOUNDS, stateAt } from '../../packages/templates/difficulty-confirm/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/difficulty-confirm/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C133 难度二段确认', () => {
  it('T-TPL-C133-1 指针先到，按压前保留旧档，原片没有额外的选中点或亮框', () => {
    expect(confirmAt(11).pointer.alpha).toBe(0);
    expect(confirmAt(12).pointer.alpha).toBe(1);
    expect(confirmAt(42).pointer).toMatchObject({ x: 395, y: 194 });
    expect(stateAt(55)).toEqual({ changed: false, hover: false });
    expect(d.option1).toBe('Normal');
    expect(defaultParams(params, { locale: 'zh-CN' })).toMatchObject({
      label: '难度：', option1: '普通', option2: '困难', option3: '极限',
    });
    expect(d).toMatchObject({ label: 'Difficulty:', option2: 'Hard', option3: 'Hardcore' });
  });
  it('T-TPL-C133-2 压至最窄时换字，只有一档可见，回弹不撤销', () => {
    expect([55, 56, 57, 72, 55].map((f) => stateAt(f).changed ? d.option3 : d.option1)).toEqual(['Normal', 'Hardcore', 'Hardcore', 'Hardcore', 'Normal']);
    expect([52, 56, 62, 72].map((f) => confirmAt(f).width)).toEqual([340, 320, 320, 340]);
    expect(confirmAt(56).pointer.scale).toBeCloseTo(0.75);
    expect(SOUNDS).toEqual([15, 64, 150]);
  });
  it('T-TPL-C133-3 反向调档与静音预设均有效', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ fromIndex: 3, toIndex: 1 });
      expect(takes[2]).toMatchObject({ sound: null, moveSound: null, showCursor: false });
    }
  });
  it('T-TPL-C133-4 变速后可逆，退出时光标向左下移动，微转角变号', () => {
    expect(win.duration * 60).toBeCloseTo(158);
    const alt = overlayWindows(30, 0.7, 3, 0.25);
    for (const f of [11, 12, 13, 55, 56, 57, 63, 64, 65, 147, 148, 149, 56]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    expect(confirmAt(46).angle).toBeLessThan(0);
    expect(confirmAt(118).angle).toBeGreaterThan(0);
    expect(confirmAt(140).pointer.x).toBeLessThan(confirmAt(125).pointer.x);
    expect(confirmAt(140).pointer.y).toBeGreaterThan(confirmAt(125).pointer.y);
    expect(confirmAt(148).width).toBe(0);
  });
  it('T-TPL-C133-5 空帧不漏出快门残片，指针与底板分别进退', () => {
    for (const f of [7, 7.49, 147.51, 148]) expect(confirmAt(f).width).toBe(0);
    for (const f of [7.51, 8, 146, 147.49]) expect(confirmAt(f).width).toBeGreaterThan(0);
    expect([11.49, 11.51, 142.49, 142.51].map(f => confirmAt(f).pointer.alpha)).toEqual([0, 1, 1, 0]);
    expect(confirmAt(42).height).toBeCloseTo(72.857, 3);
    expect(confirmAt(90).angle).toBeCloseTo(-.0023, 5);
    expect(confirmAt(120).width).toBeCloseTo(327.2);
    expect(confirmAt(130).width).toBeCloseTo(300.3);
    expect(confirmAt(60).width).toBeLessThan(confirmAt(56).width);
    expect(confirmAt(60).pointer.scale).toBeLessThan(confirmAt(56).pointer.scale);
    for (let f = 0; f <= 158; ++f) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  });
  it('T-TPL-C133-6 换档保持字级，双段按墨迹居中，长文字缩小，空标题没有多余间隙', () => {
    const normal = confirmCaption(47, 33, 8);
    const hardcore = confirmCaption(47, 48, 8);
    expect(normal).toEqual({ left: -40.5, option: 8.5, scale: .817 });
    expect(hardcore).toEqual({ left: -48, option: 1, scale: .817 });
    expect(confirmCaption(0, 48, 8).option).toBe(-23.5);
    expect(confirmCaption(160, 134, 8).scale * 296).toBeCloseTo(81);
    expect(confirmCaption(13, 15, 32).scale * 32).toBe(13);
  });
});
