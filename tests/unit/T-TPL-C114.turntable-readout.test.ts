import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bladeAt, barAt, CONFIRM, copyAt, copyScale, LABELS, letterAt, meters, poseAt, runeSlot, SEG, TRACK, wipeAt } from '../../packages/templates/turntable-readout/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/turntable-readout/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C114-1 三根尺共用量程，零值保留数字，并列只点亮首项', () => {
  const values = [0, 50, 100];
  expect(meters('auto', values)).toEqual({ show: true, shortest: 0 });
  expect(values.map((value, i) => barAt(210, i, value, 0).width)).toEqual([0, TRACK / 2, TRACK]);
  expect(meters('never', values).show).toBe(false);
  const tied = [85, 20, 20];
  const { shortest } = meters('always', tied);
  expect(shortest).toBe(1);
  for (const f of [187, 188, 189, 339, 340]) {
    expect(tied.map((v, i) => barAt(f, i, v, shortest).lit)).toEqual([false, f >= 188 && f < 340, false]);
  }
  for (const i of [0, 1, 2]) {
    expect(barAt(CONFIRM, i, 100, i).width).toBe(TRACK);
    expect(barAt(355, i, 100, i).width).toBe(0);
  }
});

it('T-TPL-C114-2 转台偏角只改变展品，框与读数沿各自的轨迹定位', () => {
  expect(poseAt(52, 60).yaw).toBe(60);
  expect(poseAt(95, 60).yaw).toBeGreaterThan(0);
  expect(poseAt(140, 60).yaw).toBe(0);
  for (let f = 0; f <= 403; f++) {
    expect({ ...poseAt(f, 60), yaw: 0 }).toEqual(poseAt(f, 0));
    expect(copyAt(f).scale).toBeGreaterThan(0);
  }
  expect(poseAt(210, 24)).toMatchObject({ x: 268, y: 243, scale: 1, horizon: 445 });
  expect(copyAt(210)).toEqual({ left: 488, scale: 1, y: 144 });
});

it('T-TPL-C114-5 一至十八个符文依次出现，旋转时仍在四角以内', () => {
  for (let count = 1; count <= 18; count++) {
    const slots = Array.from({ length: count }, (_, i) => runeSlot(i, count));
    for (const [i, slot] of slots.entries()) {
      expect(Math.abs(slot.x) + slot.size / Math.SQRT2).toBeLessThan(198.5);
      expect(Math.abs(slot.y) + slot.size / Math.SQRT2).toBeLessThan(197);
      if (i === 0 || i === 8) continue;
      const previous = slots[i - 1]!;
      expect(slot.start).toBeGreaterThan(previous.start);
      expect(Math.hypot(slot.x - previous.x, slot.y - previous.y)).toBeGreaterThan(slot.size);
    }
  }
});

it('T-TPL-C114-6 菱形揭露由上至下收孔，整幅展示期间四角无残孔', () => {
  const radiusAt = (f: number, x: number, y: number) => {
    const { radius, spread } = wipeAt(f);
    return radius + spread * (((x - 489) / 390) ** 2 + ((y + 21) / 390) ** 2);
  };
  expect(radiusAt(23, 489, 44)).toBeCloseTo(7, 0);
  expect(radiusAt(23, 99, 44)).toBeCloseTo(46, 0);
  expect(radiusAt(23, 489, 434)).toBeGreaterThan(55);
  for (const x of [0, 489, 960]) for (const y of [0, 44, 540]) {
    for (let f = 43; f < 353; f++) expect(radiusAt(f, x, y)).toBeLessThan(0);
  }
  for (let f = 354; f <= 365; f++) {
    expect(wipeAt(f).leave).toBe(true);
    expect(wipeAt(f).front).toBeGreaterThan(wipeAt(f - 1).front);
  }
});

it('T-TPL-C114-7 横屏标签滑入时三位数字完整，隐藏属性尺时保留原片的越界入场', () => {
  for (let f = 114; f < 358; f += .5) {
    const { left, scale } = copyAt(f);
    const fit = copyScale(left, scale, true, true);
    expect(left + fit * 385).toBeLessThanOrEqual(952.001);
    expect(copyScale(left, scale, true, false)).toBe(scale);
    expect(copyScale(294, scale, false, true)).toBe(scale);
    if (f >= 140) expect(fit).toBe(scale);
  }
});

it('T-TPL-C114-3 正面检验预设只改偏角和三项读数，两种语言可关闭模糊', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(v => applyPreset(params, v, { locale }));
    expect(a).toMatchObject({ yaw: 24, value1: 65, value2: 65, value3: 65, motionBlur: true });
    expect(b).toEqual({ ...a, yaw: 0, value1: 20, value2: 55, value3: 85 });
    for (const p of [a!, b!]) {
      expect(meters(String(p.readings), [1, 2, 3].map(i => Number(p[`value${i}`]))).show).toBe(p === b);
      const edited = { ...p, motionBlur: false };
      expect(sanitizeParams(params, edited, { locale })).toEqual(edited);
    }
  }
});

it('T-TPL-C114-4 默认含终点 404 帧，揭露、逐字、确认和收尺均能乱序复取', () => {
  const p = sanitizeParams(params, {});
  const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(w.duration * 60) + 1).toBe(404);
  const frames = [17, 30, 42, 85, 103, ...LABELS, CONFIRM, 340, 354, 365].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => [poseAt(f, 24), copyAt(f), wipeAt(f), ...LABELS.map((start, i) => [letterAt(f, start, 0, 13, false), barAt(f, i, 65, 0)])];
  const first = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(first);
  for (const f of frames) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 6);
  for (const fps of [24, 30, 60]) {
    const win = overlayWindows(fps, .55, 3.5, .6);
    for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f, 6);
  }
  for (const start of LABELS) {
    expect(letterAt(start + 3, start, 0, 13, false).alpha).toBe(1);
    expect(letterAt(start + 3, start, 12, 13, false).alpha).toBe(0);
  }
});

it('T-TPL-C114-8 默认铁剑的尖端、长轴与红光按帧定位，替换时保留物品参数', () => {
  for (const locale of ['zh-CN', 'en']) {
    expect(sanitizeParams(params, {}, { locale })).toMatchObject({ item: 'minecraft:iron_sword', bladeColor: '#FF142D' });
    expect(sanitizeParams(params, { item: 'minecraft:diamond_pickaxe' }, { locale }).item).toBe('minecraft:diamond_pickaxe');
  }
  expect([30, 31, 32, 42, 65, 85].map(f => bladeAt(f).y)).toEqual([345, 324, 304, 170, 50, 14]);
  const p = bladeAt(210);
  expect(p.x).toBe(234);
  expect(p.y).toBe(12);
  expect(p.x - Math.sin(p.tilt) * p.length).toBeCloseTo(123, 8);
  expect(p.y + Math.cos(p.tilt) * p.length).toBeCloseTo(321, 8);
  expect([254, 255, 256].map(f => bladeAt(f).sweep)).toEqual([1/16, 0, -1/16]);
  expect(bladeAt(210)).toEqual(p);
});
