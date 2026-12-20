import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { bookProjection, SEG, signalAt, SOUNDS } from '../../packages/templates/signal-enchant/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/signal-enchant/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});

it('T-TPL-C189-1 先出书再展开，框的右沿单独运动', () => {
  expect(signalAt(13, 7).open).toBe(false);
  expect(signalAt(14, 7)).toMatchObject({ open: true, x: 238, right: 307 });
  expect(signalAt(60, 7)).toMatchObject({ x: 181, width: 142, right: 485 });
  expect(signalAt(119, 7)).toMatchObject({ open: true, right: 361, width: 34 });
  expect(signalAt(120, 7)).toMatchObject({ open: false, width: 0 });
});

it('T-TPL-C189-2 错位只出现在入场，关掉扰动仍有光脉冲', () => {
  expect(signalAt(18, 7).jitter).toBe(7);
  expect(signalAt(22, 7).jitter).toBeCloseTo(-5.6);
  expect(signalAt(18, 0).pulse).toBeGreaterThan(0.5);
  expect(signalAt(80, 7).jitter).toBe(0);
  expect(SOUNDS).toEqual([4, 14, 31, 117]);
});

it('T-TPL-C189-3 中英文预设与原片帧数', () => {
  const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(121);
  for (let f = 0; f < 121; f++) {
    expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 7);
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 7);
  }
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets).toMatchObject([{ shift: 7, glint: true }, { shift: 0, glint: true }, { shift: 0, glint: false }]);
    for (const p of presets) expect(sanitizeParams(params, p, { locale })).toEqual(p);
  }
});

it('T-TPL-C189-4 变速、倒拖、重复采样', () => {
  const win = overlayWindows(30, 0.85, 2.5, 0.65);
  const sample = (f: number) => signalAt(f, 7);
  const frame = refFrameAt(timeAtRef(14, win, SEG), win, SEG);
  expect(frame).toBeCloseTo(14);
  const before = sample(frame);
  sample(SEG.outEnd);
  sample(SEG.inStart);
  expect(sample(frame)).toEqual(before);
});

it('T-TPL-C189-5 书页的投影单独收窄，原片最后一帧的整束快门仍有宽度', () => {
  expect(bookProjection(1)).toBeLessThan(bookProjection(60));
  expect(bookProjection(119)).toBeLessThan(bookProjection(94));
  for (let f = 94; f < 119; f++) {
    expect(signalAt(f + 1, 7).right).toBeLessThan(signalAt(f, 7).right);
    expect(signalAt(f + 1, 7).width).toBeLessThan(signalAt(f, 7).width);
  }
  for (const delta of [-.49, 0, .49]) {
    expect(signalAt(119 + delta, 7).width).toBeGreaterThan(25);
    expect(signalAt(119 + delta, 7).open).toBe(true);
  }
});
