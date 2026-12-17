import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { SEG, signalAt, SOUNDS } from '../../packages/templates/signal-enchant/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/signal-enchant/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});

it('T-TPL-C189-1 先出书再展开，框的右沿单独运动', () => {
  expect(signalAt(13, 7).open).toBe(false);
  expect(signalAt(14, 7)).toMatchObject({ open: true, x: 238, right: 307 });
  expect(signalAt(60, 7)).toMatchObject({ x: 181, width: 142, right: 485 });
  expect(signalAt(119, 7).open).toBe(false);
});

it('T-TPL-C189-2 错位只出现在入场，关掉扰动仍有光脉冲', () => {
  expect(signalAt(18, 7).jitter).toBe(7);
  expect(signalAt(22, 7).jitter).toBeCloseTo(-5.6);
  expect(signalAt(18, 0).pulse).toBeGreaterThan(0.5);
  expect(signalAt(80, 7).jitter).toBe(0);
  expect(SOUNDS).toEqual([4, 14, 31, 117]);
});

it('T-TPL-C189-3 中英文预设与原片帧数', () => {
  const duration = Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration);
  expect(Math.round(duration * 60) + 1).toBe(120);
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
