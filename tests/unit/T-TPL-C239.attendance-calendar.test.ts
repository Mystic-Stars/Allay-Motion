import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/attendance-calendar/src/index';
import { attendanceAt, AXIS, FRONT, pageAt, paperAt, project, slotAt, STAMPS, SEG } from '../../packages/templates/attendance-calendar/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/attendance-calendar/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (f: number) => refFrameAt(f / 60, win, SEG);

describe('T-TPL-C239 日历点名', () => {
  it('T-TPL-C239-1 日期翻落前仍显示旧人数，零值不消失', () => {
    expect([86, 87, 88].map((f) => attendanceAt(frame(f), 4, 0, 5, true).count)).toEqual([4, 0, 0]);
  });
  it('T-TPL-C239-2 人数相等时保留翻页及日期变化', () => {
    const states = [75, 81, 87].map((f) => attendanceAt(frame(f), 3, 3, 30, true));
    expect(states.map((v) => v.flip)).toEqual([1, 0, 1]);
    expect(states.map((v) => v.date)).toEqual([30, 31, 31]);
    expect(states.map((v) => v.count)).toEqual([3, 3, 3]);
  });
  it('T-TPL-C239-3 双语默认值与人数减少预设', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((preset) => applyPreset(params, preset, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[0]).toMatchObject({
        left: 'DAILY EVENT', right: 'NEW CALENDAR', label: 'Players Left', skin: { source: 'default', model: 'wide' },
        font: { family: 'minecraft:default' }, headerFont: { family: 'minecraft:default' },
      });
      const p = takes[1]!;
      expect(p).toMatchObject({ before: 8, after: 3, daily: true });
      expect([86, 87, 170].map((f) => attendanceAt(frame(f), Number(p.before), Number(p.after), 5, true).count)).toEqual([8, 3, 3]);
    }
  });
  it('T-TPL-C239-4 逐格核对初现、放大、反向回跳及末段提前换值', () => {
    expect(STAMPS).toEqual([19, 26, 33, 39, 45, 53]);
    const step = [.445, .354, .423, .45, .37, .628];
    STAMPS.forEach((n, i) => {
      const at = (k: number) => slotAt(frame(k), i).scale;
      expect(at(n - 1)).toBe(0);
      expect(at(n)).toBeGreaterThan(0);
      expect(at(n + 1)).toBeCloseTo(step[i]!);
      expect(at(98)).toBe(1);
      expect(at(n + 1)).toBeCloseTo(step[i]!);
    });
    expect([20, 21, 22, 30, 90, 98, 168, 169, 170, 171, 182, 170].map((f) => attendanceAt(frame(f), 100, 45, 5, false).count))
      .toEqual([100, 99, 99, 96, 76, 74, 50, 50, 49, 49, 45, 49]);
  });
  it('按装订轴核对第 20、28、39、60、98 帧的正页和物件投影', () => {
    expect([0, 1, 2].map((f) => pageAt(frame(f), 0).visible)).toEqual([false, false, true]);
    expect([15, 16, 17].map((f) => pageAt(frame(f), FRONT).visible)).toEqual([false, false, true]);
    const at = (n: number) => pageAt(frame(n), FRONT);
    expect([20, 28, 39, 60, 98].map((f) => Math.round(at(f).height + AXIS))).toEqual([162, 260, 286, 279, 284]);
    const chest = slotAt(20, 0);
    const point = project(at(20), chest.x, chest.y);
    expect(point.x + 320).toBeCloseTo(122, 0);
    expect(180 - point.y).toBeCloseTo(113, 0);
    expect(project(at(98), 309.5, 96.4)).toMatchObject({ x: -10.5, sx: 1, sy: 1 });
    expect(at(185).scale).toBeCloseTo(.025);
    expect(at(186).scale).toBe(0);
  });
  it('默认帧数包含端点，变速后的各段可反解', () => {
    expect(frameCount(win.duration, 60)).toBe(190);
    expect(win.duration * 60).toBeCloseTo(189, 8);
    const changed = overlayWindows(30, .43, 2.1, .65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });

  it.each([
    { width: 1920, daily: false, k: 3 },
    { width: 1080, daily: true, k: 2 },
  ])('T-TPL-C239-5 宽 $width 时按纸页倍率绘制标题、人数和日期，换日不丢缩放', async ({ width, daily, k }) => {
    const scene = new THREE.Scene();
    const ink = new Map<InstanceType<typeof THREE.Object3D>, TextOptions>();
    const missing = async (_id: string, opts: { optional: boolean }) => {
      expect(opts.optional).toBe(true);
      return null;
    };
    const instance = await template.setup({
      THREE, scene, params: { ...defaults, daily, day: 9 }, stage: { width, height: 1080, fps: 60 },
      resources: { texture: missing, item: missing, entity: missing }, audio: { cue() {} },
      text: { create(opts: TextOptions) {
        const object = new THREE.Object3D();
        ink.set(object, opts);
        return { object, width: 6 * opts.size, height: 8 * opts.size, setOpacity() {} };
      } },
    } as unknown as SetupContext);
    const labels = [...ink.values()];
    expect(labels.find(o => o.text === 'D')!.size).toBeCloseTo(2.3 * k);
    expect(labels.find(o => o.text === 'W')!.size).toBeCloseTo(2.3 * k);
    expect(labels.find(o => o.text === 'P')!.size).toBeCloseTo(2.1 * k);
    expect(labels.find(o => o.color === '#292929')!.size).toBeCloseTo(2.1 * k);
    expect(labels.find(o => o.color === '#272727')!.size).toBeCloseTo(3.71 * k);
    for (const n of daily ? [80, 81, 87, 80] : [47, 95, 142]) {
      instance.update(n / 60);
      scene.updateMatrixWorld(true);
      const pose = pageAt(frame(n), FRONT);
      const scale = Math.min(3, width / 610) * pose.scale;
      const state = attendanceAt(frame(n), 100, 45, 9, daily);
      let count = '', date = '';
      scene.traverseVisible(object => {
        const opts = ink.get(object);
        if (opts?.align !== 'left' || opts.color !== '#FFFFFF') return;
        if (typeof opts.font === 'object' && opts.font.shadow) {
          date += String(opts.text);
          expect(opts.size).toBeCloseTo(3.8 * k);
          expect(object.matrixWorld.elements[5] * k).toBeCloseTo(project(pose, 309.5, 96.4).sy * scale * state.flip);
        } else {
          count = String(opts.text) + count;
          expect(opts.size).toBeCloseTo(3.71 * k);
          expect(object.matrixWorld.elements[0] * k).toBeCloseTo(project(pose, 256.7, 249.25).sx * scale);
        }
      });
      expect(count).toBe(String(state.count));
      expect(date).toBe(daily ? String(state.date) : '');
    }
    instance.dispose?.();
  });

  it('T-TPL-C239-6 背页环顶与下沿分开校正，正页保持物品投影坐标', () => {
    expect(defaults.motionBlur).toBe(true);
    for (const [n, top] of [[6, 61], [12, 57], [17, 56]] as const) {
      const back = paperAt(n, 0);
      const ring = back.axis - 20.1 * back.height / (back.flare * 214 + 20.1 * (back.flare - 1));
      expect(Math.abs(ring - top)).toBeLessThan(1);
      expect(back.axis + back.height).toBeCloseTo(AXIS + pageAt(n, 0).height + 2, 6);
    }
    for (const n of [17, 20, 28, 39, 60, 98, 185, 17]) {
      expect(paperAt(n, FRONT)).toEqual({ ...pageAt(n, FRONT), axis: AXIS });
    }
    for (let i = 0; i < FRONT; i++) expect(paperAt(0, i).height).toBe(0);
  });
});
