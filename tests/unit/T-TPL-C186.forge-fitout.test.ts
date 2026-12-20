import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, finishLight, HAMMER, ITEM, offsetAt, panelVisible, scaleAt, SEATS, SEG, SLOT, TITLE } from '../../packages/templates/forge-fitout/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/forge-fitout/manifest.json', import.meta.url), 'utf8')));
const sample = (f: number) => [offsetAt(f), ...SEATS.map((seat) => scaleAt(f, Math.round(f), seat))];

it('T-TPL-C186-1 附料跟随面板，基底和成品各自从中心弹出，成品不提前泄露', () => {
  expect(sample(28)).toEqual([2, 0, 1, 0]);
  expect(sample(29)).toEqual([0, 0.025, 1, 0]);
  expect(sample(37)).toEqual([0, 1.05, 1, 0]);
  expect(sample(126)).toEqual([0, 1, 1, 0]);
  expect(sample(127)).toEqual([0, 1, 1, 0.135]);
  expect(sample(134)).toEqual([0, 1, 1, 1.05]);
  expect(sample(141)).toEqual([0, 1, 1, 1]);
  expect(CUES).toEqual({ enter: 1, place: 41, upgrade: 133, leave: 219 });
});

it('T-TPL-C186-2 两个输入互换资源，左侧仍为基底、中央仍为附料，槽距与标题锚点固定', () => {
  const params = sanitizeParams(manifest.params!, { base: 'minecraft:diamond', addition: 'minecraft:golden_chestplate' });
  expect(SEATS.map(({ key, x }) => [params[key], x])).toEqual([
    ['minecraft:diamond', 307.5], ['minecraft:golden_chestplate', 614.75], ['minecraft:diamond_chestplate', 978.75],
  ]);
  expect(SLOT).toBe(112.5);
  expect(ITEM * 14 / 16).toBeCloseTo(93, 0);
  expect(TITLE.x - HAMMER.x - HAMMER.width).toBe(80.5);
  expect(TITLE.x + TITLE.width).toBe(897);
});

it('T-TPL-C186-3 中英文两预设仅改变附料，动态模糊可关闭并随参数保存', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [first, second] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(first).toMatchObject({ addition: 'minecraft:diamond', motionBlur: true, title: locale === 'en' ? 'Upgrade Gear' : '升级装备' });
    expect(second).toEqual({ ...first, addition: 'minecraft:gold_ingot' });
    const saved = { ...second, motionBlur: false };
    expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    const win = overlayWindows(60, Number(first!.inDuration), Number(first!.hold), Number(first!.outDuration));
    expect(Math.ceil(60 * win.duration - 1e-6) + 1).toBe(235);
    for (let f = 1; f <= 234; f++) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 7);
  }
});

it('T-TPL-C186-4 事件前后一帧、乱序和子帧，改时长仍在首末留白', () => {
  const frames = [2, 7, 29, 37, 127, 134, 216, 232, 233, 234, 237, ...Object.values(CUES)].flatMap((f) => [f - 1, f, f + 1]);
  const before = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(before);
  expect([2, 10, 20, 217, 230, 233, 238].map(offsetAt)).toEqual([594, 212, 45, 2, 180.5, 298, 720]);
  expect(offsetAt(10.5)).toBeCloseTo(199.5);
  for (const fps of [24, 30, 60]) {
    const win = overlayWindows(fps, 0.2, 1.6, 0.3);
    const last = Math.ceil(win.duration * fps - 1e-6);
    // 引擎包含时长终点。末帧前仍允许看到参考的最后一张半屏工位。
    for (const dt of [-0.49, 0, 0.49]) {
      const t = Math.min(last / fps, win.duration) + dt / fps;
      const frame = refFrameAt(Math.round(t * fps) / fps, win, SEG);
      expect(panelVisible(true, frame, offsetAt(refFrameAt(t, win, SEG)))).toBe(false);
    }
    expect(panelVisible(true, 233, offsetAt(233.49))).toBe(true);
    expect(panelVisible(true, 237, offsetAt(237.49))).toBe(false);
    expect(panelVisible(false, 0, 0)).toBe(false);
    expect(refFrameAt(timeAtRef(127, win, SEG), win, SEG)).toBeCloseTo(127);
  }
});

it('T-TPL-C186-5 片尾保留整束 f233，f234 子帧全部透明，不再外推四张工位', () => {
  expect(SEG.outEnd).toBe(233);
  for (const delta of [-.49, -.21875, 0, .21875, .49]) {
    expect(panelVisible(true, 233, offsetAt(233 + delta))).toBe(true);
    expect(panelVisible(true, 234, offsetAt(234 + delta))).toBe(false);
  }
  const cover = Array.from({ length: 8 }, (_, i) => offsetAt(233 + (i - 3.5) / 16) / 2);
  expect(Math.abs(cover.reduce((sum, v) => sum + v, 0) / cover.length - 149)).toBeLessThan(.5);
  expect(SEATS.map(s => [s.itemX, s.itemY])).toEqual([[307, 439], [614, 439], [977.5, 439.5]]);
  expect(TITLE.space).toBe(2);
  expect(finishLight(171)).toBeGreaterThan(finishLight(145));
  expect(finishLight(171)).toBeGreaterThan(finishLight(210));
});
