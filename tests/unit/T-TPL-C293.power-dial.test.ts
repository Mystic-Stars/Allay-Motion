import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { SEG, badgeAt, dialAt, route, selectionAt, STEPS } from '../../packages/templates/power-dial/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/power-dial/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});

const path = route(8, 4, 3);
it('T-TPL-C293-1 每七帧换格，指针连续过零，第三格到 176 帧才确认', () => {
  expect(STEPS).toEqual([122, 129, 136, 143, 150, 157, 164]);
  expect([121, ...STEPS].map((f) => selectionAt(f, path).index + 1)).toEqual([4, 5, 6, 7, 8, 1, 2, 3]);
  expect(dialAt(151.5, path).angle).toBeLessThan(dialAt(152.5, path).angle);
  expect(selectionAt(175, path).confirmed).toBe(false);
  expect(selectionAt(176, path)).toEqual({ index: 2, confirmed: true });
});

it('T-TPL-C293-2 缩到两项时夹紧起终点，画面退完后保留声音尾段', () => {
  expect(route(2, 8, 7)).toEqual({ count: 2, start: 1, steps: 0 });
  expect(selectionAt(164, route(5, 1, 5)).index).toBe(4);
  expect(dialAt(79, path).pointer).toBe(0);
  expect(dialAt(80, path).pointer).toBeGreaterThan(0);
  expect(dialAt(298, path).scale).toBeGreaterThan(0);
  expect(dialAt(299, path).scale).toBe(0);
});

it('T-TPL-C293-3 中英文预设与原片帧数', () => {
  const duration = Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration);
  expect(Math.round(duration * 60) + 1).toBe(347);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets).toMatchObject([{ count: 8, labels: false, motionBlur: false }, { count: 5, from: 1, to: 5 }, { labels: true }]);
    for (const p of presets) expect(sanitizeParams(params, p, { locale })).toEqual(p);
  }
});

it('T-TPL-C293-4 变速、倒拖、重复采样', () => {
  const win = overlayWindows(30, 0.85, 2.5, 0.65);
  const sample = (f: number) => dialAt(f, path);
  const frame = refFrameAt(timeAtRef(152, win, SEG), win, SEG);
  expect(frame).toBeCloseTo(152);
  const before = sample(frame);
  sample(SEG.outEnd);
  sample(SEG.inStart);
  expect(sample(frame)).toEqual(before);
});

it('T-TPL-C293-5 左侧徽记延后露出，停盘后按各自中心定位，确认只弹一次', () => {
  expect(badgeAt(20, 6, 8, false).reveal).toBe(0);
  expect(badgeAt(20, 2, 8, false).reveal).toBe(1);
  expect(badgeAt(24, 6, 8, false).reveal).toBeCloseTo(.49);
  expect(badgeAt(98, 0, 8, false)).toEqual({ x: -1, y: -131, reveal: 1 });
  expect(badgeAt(98, 6, 8, false)).toEqual({ x: -130, y: 4, reveal: 1 });
  expect([178, 181, 186, 198].map(f => dialAt(f, path).flash)).toEqual([0, 1, .78, 0]);
  expect(badgeAt(20, 4, 5, true).reveal).toBe(1);
});
