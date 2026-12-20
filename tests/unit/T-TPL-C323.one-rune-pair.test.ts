import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { bookSample, SEG, roman, runeAt } from '../../packages/templates/one-rune-pair/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/one-rune-pair/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});

it('T-TPL-C323-1 暗框起止与慢放大', () => {
  expect(runeAt(29).open).toBe(false);
  expect(runeAt(30)).toMatchObject({ open: true, right: 309, x: 262 });
  expect(runeAt(140)).toMatchObject({ width: 104, right: 444 });
  expect(runeAt(166).width).toBe(37);
  expect(runeAt(167)).toMatchObject({ open: false, width: 0 });
});

it('T-TPL-C323-2 单条附魔用一至八级罗马数字', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 8].map(roman)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);
  expect(roman(9)).toBe('');
});

it('T-TPL-C323-3 中英文预设与原片帧数', () => {
  const duration = Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration);
  expect(Math.round(duration * 60) + 1).toBe(175);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets).toMatchObject([{ level: 4 }, { level: 8 }, { level: 1 }]);
    for (const p of presets) expect(sanitizeParams(params, p, { locale })).toEqual(p);
  }
});

it('T-TPL-C323-4 变速、倒拖、重复采样', () => {
  const win = overlayWindows(30, 0.85, 2.5, 0.65);
  const sample = (f: number) => runeAt(f);
  const frame = refFrameAt(timeAtRef(30, win, SEG), win, SEG);
  expect(frame).toBeCloseTo(30);
  const before = sample(frame);
  sample(SEG.outEnd);
  sample(SEG.inStart);
  expect(sample(frame)).toEqual(before);
});

it('T-TPL-C323-5 书、框、文字按各自事件揭开，末次紫光和收尾不受子帧抢跑影响', () => {
  expect(bookSample(0.2, 0).visible).toBe(false);
  expect(bookSample(1, 1).width).toBe(11.5);
  expect(bookSample(29.8, 30)).toMatchObject({ open: true, text: false });
  expect(bookSample(31.2, 31).text).toBe(false);
  expect(bookSample(31.8, 32).text).toBe(true);
  expect(runeAt(32).right).toBe(321);
  expect(runeAt(100).y).toBe(176);
  expect(runeAt(163).pulse).toBeGreaterThan(runeAt(150).pulse);
  expect(bookSample(166.2, 166)).toMatchObject({ visible: true, text: true, edge: 368 });
  expect(bookSample(166.8, 167)).toMatchObject({ visible: false, open: false, text: false });
});
