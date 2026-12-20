import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/ten-day-strip/src/index';
import {
  AXIS, dayCell, DAYS, FRONT, pagePose, pageTravel, project, RINGS, SEG, stampScale, stripScale,
} from '../../packages/templates/ten-day-strip/src/track';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ten-day-strip/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(n / 60, win, SEG);

describe('T-TPL-C234 十日打卡', () => {
  it('T-TPL-C234-1 截至当天，后面的格子只有编号', () => {
    for (const day of [1, 6, 10]) {
      expect(DAYS.map((_, i) => stampScale(frame(100), i, day))).toEqual(Array.from({ length: 10 }, (_, i) => Number(i < day)));
    }
  });
  it('T-TPL-C234-2 十件物品保持行序，投影在第 54 帧向上回弹', () => {
    const cells = DAYS.map((_, i) => dayCell(i));
    expect(cells).toHaveLength(10);
    expect(cells.map((p) => p.y)).toEqual([91.7, 91.7, 91.7, 91.7, 91.7, 150.2, 150.2, 150.2, 150.2, 150.2]);
    for (const i of [0, 5]) {
      expect(cells.slice(i, i + 5).map((p) => Math.round(p.x + 323.5))).toEqual([208, 265, 322, 380, 437]);
    }
    const bounce = pagePose(frame(54), FRONT);
    expect(bounce.height + AXIS).toBeCloseTo(253.6);
    const lip = project(bounce, -169.83, 198);
    expect(lip.x + 323.5).toBeCloseTo(168.62, 1);
    expect(lip.y).toBeCloseTo(bounce.height);
    expect(project(bounce, 0, 49.67).y + AXIS).toBeCloseTo(128.58, 0);
  });
  it('T-TPL-C234-3 语言切换保留原片标题与三种预设', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'tenth-day', 'sixth-day']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      expect(takes.map((p) => p.day)).toEqual([10, 10, 6]);
      expect(takes[0]).toMatchObject({ label: 'Upcoming Event', font: { family: 'minecraft:default', shadow: true } });
      expect(takes[0]?.label).not.toBe(takes[1]?.label);
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
    }
  });
  it('T-TPL-C234-4 按实际输出帧核对十次落格、放大、回跳和变速', () => {
    expect(frameCount(win.duration, 60)).toBe(176);
    const changed = overlayWindows(30, 0.42, 2.4, 0.51);
    [43, 47, 51, 55, 59, 63, 68, 73, 79, 85].forEach((f, i) => {
      const state = (n: number) => Number(stampScale(frame(n), i, 10).toFixed(6));
      expect([f - 1, f, f + 1, 100, f - 1, f].map(state)).toEqual(i === 9 ? [0, 0.72, 0.93, 1, 0, 0.72] : [0, 1, 1, 1, 0, 1]);
      expect(timeAtRef(f, win, SEG)).toBeCloseTo(f / 60);
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    });
    expect(stripScale(frame(162))).toBeCloseTo(0.228);
    expect(stripScale(frame(163))).toBe(0);
    expect(stripScale(frame(163 - 0.25))).toBe(0);
    expect([19, 20, 21, 35, 43, 54, 80, 43].map((n) => Math.round(pagePose(frame(n), FRONT).height + AXIS)))
      .toEqual([83, 83, 86, 155, 281, 254, 281, 281]);
    expect(pagePose(frame(0), 0).visible).toBe(false);
  });

  it.each([
    { label: 'Upcoming Event', scale: 1, parts: Array.from('UpcomingEvent') },
    { label: '十日收官', scale: .5, parts: ['十日收官'] },
  ])('T-TPL-C234-5 $label 标题、阴影和格号按纸页倍率绘制，保留字距和右对齐', async ({ label, scale, parts }) => {
    const scene = new THREE.Scene();
    const ink: (TextOptions & { object: InstanceType<typeof THREE.Object3D> })[] = [];
    const missing = async (_id: string, opts: { optional: boolean }) => {
      expect(opts.optional).toBe(true);
      return null;
    };
    const instance = await template.setup({
      THREE, scene, params: { ...defaults, label, scale }, stage: { width: 1920, height: 1080, fps: 60 },
      resources: { texture: missing, item: missing, entity: missing }, audio: { cue() {} },
      text: { create(opts: TextOptions) {
        const object = new THREE.Object3D();
        ink.push({ ...opts, object });
        return { object, width: String(opts.text).length * 6 * opts.size, height: 8 * opts.size, setOpacity() {} };
      } },
    } as unknown as SetupContext);
    instance.update(88 / 60);
    scene.updateMatrixWorld(true);
    const fit = 3 * scale;
    const title = ink.filter(o => !o.align && o.color === '#FFFFFF');
    const shadow = ink.filter(o => o.color === '#670718');
    const numbers = ink.filter(o => o.align === 'right');
    expect(title.map(o => o.text)).toEqual(parts);
    expect(shadow.map(o => o.text)).toEqual(parts);
    for (const o of [...title, ...shadow]) expect(o.size).toBeCloseTo(7 / 3 * Math.ceil(fit));
    expect(numbers).toHaveLength(10);
    for (const o of numbers) expect(o.size).toBeCloseTo(5 / 3 * Math.ceil(fit));
    const x = title[0]!.object.matrixWorld.elements[12];
    expect(x).toBeCloseTo((3.5 - 149.7) * fit);
    expect(shadow[0]!.object.matrixWorld.elements[12] - x).toBeCloseTo(7 / 3 * fit);
    if (parts.length > 1) expect(title[1]!.object.matrixWorld.elements[12] - x).toBeCloseTo((14 - .835) * fit);
    expect(numbers[9]!.object.matrixWorld.elements[0] * numbers[9]!.size).toBeCloseTo(5 / 3 * fit);
    expect(numbers[9]!.object.matrixWorld.elements[12]).toBeCloseTo((3.5 + 2 * 57.73 + 25.3) * fit);
    instance.dispose?.();
  });
});

it('T-TPL-C234-6 装订环对齐两端和中点，拖影只随对应纸页变化', () => {
  const xs = Array.from({ length: 15 }, (_, i) => 323.5 + (i - 7) * RINGS.pitch);
  expect(xs.map(Math.round)).toEqual([173, 195, 216, 238, 259, 281, 302, 324, 345, 366, 388, 409, 431, 452, 474]);
  expect(AXIS + RINGS.top).toBeCloseTo(76.12);
  expect(AXIS + RINGS.bottom).toBeCloseTo(92.23);
  expect(pageTravel(21, 0).height).toBeGreaterThan(9);
  expect(pageTravel(41, FRONT)).toEqual(pageTravel(21, 0));
  expect(pageTravel(47, FRONT).height).toBeLessThan(0);
  expect(pageTravel(101, FRONT)).toEqual({ height: 0, flare: 0 });
});
