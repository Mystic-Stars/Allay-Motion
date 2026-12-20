import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { DAYS, stampScale } from '../../packages/templates/_lib/src/calendar-track';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/tear-off-date/src/index';
import { calendarBlur, calendarScale, dayCell, FRONT, modelOffset, pagePose, project, SEG, sheetLight } from '../../packages/templates/tear-off-date/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/tear-off-date/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(n / 60, win, SEG);

describe('T-TPL-C140 撕页大日历', () => {
  it('T-TPL-C140-1 跨月用旧页 31 和新页 1，不补中间日期', () => {
    expect(applyPreset(params, presets[1]!, { locale: 'en' })).toMatchObject({ mode: 'date', oldDay: 31, newDay: 1 });
    expect(pagePose(18, FRONT - 1).visible).toBe(true);
    expect(pagePose(18, FRONT).visible).toBe(false);
    expect(pagePose(43, FRONT - 1).visible).toBe(false);
    expect(pagePose(43, FRONT).visible).toBe(true);
  });

  it('T-TPL-C140-2 七层下沿和正页回弹与原片同帧，物品跟随格线透视', () => {
    expect(Array.from({ length: FRONT + 1 }, (_, i) => pagePose(22, i).height + 83)).toEqual([283, 268, 223, 187, 159, 110, 87.5]);
    expect(pagePose(31, FRONT).height).toBeLessThan(pagePose(31, FRONT - 1).height);
    expect([42, 43, 44, 54, 76].map((n) => pagePose(n, FRONT).height + 83)).toEqual([283, 285, 280, 257, 284]);
    const cell = dayCell(0);
    const at = (n: number) => project(pagePose(n, FRONT), cell.x, cell.y);
    expect(324 + at(54).x).toBeCloseTo(212.5, 0);
    expect(83 - at(54).y).toBeCloseTo(166, 0);
    expect(324 + at(76).x).toBeCloseTo(208.05);
    expect(83 - at(76).y).toBeCloseTo(174.6);
  });

  it('T-TPL-C140-3 双语界面默认同一片头，跨月预设保留单日版式', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'new-month']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const standard = applyPreset(params, presets[0]!, { locale });
      expect(standard).toMatchObject({
        mode: 'events', oldDay: 14, newDay: 15, label: 'Upcoming Events', font: { family: 'minecraft:default' },
        slot1: 'minecraft:chest', slot4: 'minecraft:experience_bottle', slot10: 'minecraft:end_portal_frame',
      });
      for (const p of presets) {
        const take = applyPreset(params, p, { locale });
        expect(sanitizeParams(params, take)).toEqual(take);
      }
    }
  });

  it('T-TPL-C140-4 首帧、十个落格拍点和退出都按实际输出帧取样', () => {
    expect(frameCount(win.duration, 60)).toBe(181);
    for (const [i, n] of DAYS.entries()) {
      const stamp = (f: number) => stampScale(frame(f), i, 10);
      expect(stamp(n - 1)).toBe(0);
      expect(stamp(n)).toBeCloseTo(i === 9 ? 0.72 : 1);
      expect(stamp(n + 1)).toBeCloseTo(i === 9 ? 0.93 : 1);
      expect(stamp(90)).toBe(1);
      expect(stamp(n - 1)).toBe(0);
    }
    for (const hold of [85 / 60, 4]) {
      const changed = overlayWindows(60, 44 / 60, hold, 0.85);
      expect(timeAtRef(43, changed, SEG) * 60).toBeCloseTo(43);
      expect(refFrameAt(timeAtRef(73, changed, SEG), changed, SEG)).toBeCloseTo(73);
    }
    expect(calendarScale(frame(128))).toBe(1);
    expect(calendarScale(frame(154))).toBeCloseTo(0.711);
    expect(calendarScale(frame(162))).toBeCloseTo(0.24);
    expect(calendarScale(frame(163))).toBeCloseTo(0);
  });

  it('T-TPL-C140-5 真实入口分配箱子实体和带眼结构，回拖时恢复物件遮挡', async () => {
    const book = {
      scene: new THREE.Scene(), object: new THREE.Group(),
      setOpacity() {}, setEffects() {}, dispose() {},
    };
    const entities: string[] = [];
    const palettes: string[][] = [];
    const cues: number[] = [];
    let released = 0;
    const instance = await template.setup({
      THREE, params: defaults, scene: new THREE.Scene(), stage: { width: 1920, height: 1080, fps: 60 },
      compositions: { create: () => book },
      text: { create: () => ({ object: new THREE.Object3D(), width: 12 }) },
      resources: {
        texture: async () => new THREE.Texture(),
        entity: async (id: string) => {
          entities.push(id);
          return { object: new THREE.Group() };
        },
        item: async () => ({ single: () => new THREE.Group() }),
        buildStructure: async ({ palette }: { palette: string[] }) => {
          palettes.push(palette);
          return { mesh: () => ({ object: new THREE.Group(), dispose: () => { released++; } }) };
        },
      },
      audio: { cue: (_sound: string, at: number) => cues.push(Math.round(at * 60)) },
    } as unknown as SetupContext);
    expect(entities).toEqual(['minecraft:chest']);
    expect(palettes).toEqual([['air', 'minecraft:end_portal_frame[eye=true,facing=north]']]);
    expect(cues).toEqual([14, 24, 34, ...DAYS]);
    // 文字也有独立的缩放组，用全部落格时的物件层识别十个槽位。
    instance.update(90 / 60);
    const slots = book.scene.children[0]!.children.filter((o) => o.position.z === 47);
    expect(slots).toHaveLength(10);
    for (const n of [0, 42, 43, 47, 85, 87, 163, 180, 42, 43]) {
      instance.update(n / 60);
      expect(book.object.visible).toBe(n > 0 && n < 163);
      if (book.object.visible) expect(slots.filter((s) => s.visible)).toHaveLength(DAYS.filter((f) => n >= f).length);
    }
    instance.dispose?.();
    expect(released).toBe(3);
  });

  it.each(['events', 'date'])('T-TPL-C140-6 %s 按合成内的三倍纸页绘字，缩小成片不改变字形锚点', async (mode) => {
    const book = {
      scene: new THREE.Scene(), object: new THREE.Group(),
      setOpacity() {}, setEffects() {}, dispose() {},
    };
    const labels = new Map<string, { size: number; object: InstanceType<typeof THREE.Object3D> }>();
    const missing = async (_id: string, opts: { optional: boolean }) => {
      expect(opts.optional).toBe(true);
      return null;
    };
    const instance = await template.setup({
      THREE, scene: new THREE.Scene(), stage: { width: 1920, height: 1080, fps: 60 },
      params: { ...defaults, mode, scale: .5 }, compositions: { create: () => book },
      resources: { texture: missing, item: missing, entity: missing }, audio: { cue() {} },
      text: { create({ text, size }: TextOptions) {
        const object = new THREE.Object3D();
        labels.set(String(text), { size, object });
        return { object, width: String(text).length * 6 * size, height: 8 * size, setOpacity() {} };
      } },
    } as unknown as SetupContext);
    instance.update(90 / 60);
    book.scene.updateMatrixWorld(true);
    expect(book.object.scale.x).toBe(.5);
    const title = labels.get(String(mode === 'date' ? defaults.weekday : defaults.label))!;
    expect(title.size).toBeCloseTo(2.2 * 3);
    expect(title.object.matrixWorld.elements[12]).toBeCloseTo(12 - 162.7 * 3);
    const number = labels.get(mode === 'date' ? '15' : '10')!;
    if (mode === 'date') expect(labels.get('14')!.size).toBeCloseTo(12.3 * 3);
    expect(number.size).toBeCloseTo((mode === 'date' ? 12.3 : 1.62) * 3);
    expect(number.object.matrixWorld.elements[0]).toBeCloseTo(1);
    expect(number.object.matrixWorld.elements[12]).toBeCloseTo(12 + (mode === 'date' ? 0 : dayCell(9).x + 25.9) * 3);
    instance.dispose?.();
  });
});

it('T-TPL-C140-7 翻页分层，静止文字不叠加退场模糊，模型锚点跟随纸页缩放', () => {
  expect(Array.from({ length: 7 }, (_, i) => sheetLight(i))).toEqual([.368, .645, .368, .645, .368, .645, 1]);
  expect([43, 99, 120].map(calendarBlur)).toEqual([.48, .48, .48]);
  expect(calendarBlur(160)).toBeGreaterThan(calendarBlur(140));
  const center = dayCell(7);
  const offset = modelOffset('minecraft:end_portal_frame');
  const anchor = (f: number) => project(pagePose(f, FRONT), center.x + offset.x, center.y + offset.y);
  expect(324 + anchor(99).x).toBeCloseTo(322.45);
  expect(83 - anchor(99).y).toBeCloseTo(230.8);
  expect(anchor(54).y).toBeGreaterThan(anchor(99).y);
  expect(modelOffset('minecraft:diamond')).toEqual({ x: 0, y: 0 });
});
