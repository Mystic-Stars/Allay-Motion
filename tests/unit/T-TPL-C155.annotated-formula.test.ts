import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { annotatedSheetAt, formulaEvents, formulaPosition } from '../../packages/templates/_lib/src/nine-grid';
import { iconPose, sheetTravel } from '../../packages/templates/annotated-formula/src/sheet';
import { annotationPose, coverOpacity, noteAt, noteLift, paperTop } from '../../packages/templates/annotated-formula/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/annotated-formula/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});
it('T-TPL-C155-1 第四位连接成品，前三位各从相应原料格移出', () => {
  for (const vertical of [true, false]) {
    for (const target of [1, 2, 3, 4]) {
      const start = noteAt(118, vertical, target, '说明');
      expect(start).toMatchObject(formulaPosition(target === 4 ? 9 : target - 1, vertical));
      const end = noteAt(245, vertical, target, '说明');
      expect(end.x).toBeCloseTo(vertical ? 0 : -93);
      expect(end.y).toBeCloseTo(vertical ? -59 : 8);
      expect(end.zoom * (target === 4 ? 85 : 53.5)).toBeCloseTo(85);
    }
  }
});

it('T-TPL-C155-2 空白说明没有标注和引线', () => {
  for (const f of [157, 158, 159, 188, 245, 310]) expect(noteAt(f, false, 4, '  \n ').note).toBe(false);
});

it('T-TPL-C155-4 上料早 23 帧，旁注按中心帧揭示并随成品退出', () => {
  const events = formulaEvents(Array<string>(9).fill('a'), true, true);
  expect(events.slots.map((s) => s.start)).toEqual([19, 26, 33, 40, 47, 54, 61, 68, 75]);
  expect(events.reveal).toBe(86);
  const p = noteAt(158, false, 4, '说明');
  expect(noteAt(157.49, false, 4, '说明', 157).note).toBe(false);
  expect(p).toMatchObject({ input: 0, note: true, offset: -220 });
  expect(noteAt(159, false, 4, '说明').offset).toBeGreaterThan(p.offset);
  expect(noteAt(210, false, 4, '说明').offset).toBe(0);
  expect(annotatedSheetAt(303)).toEqual({ top: 8, y: 38 });
  expect(annotatedSheetAt(306)).toEqual({ top: 114, y: 189 });
  expect(annotatedSheetAt(318).top).toBe(360);
  expect(noteAt(158, false, 4, '说明')).toEqual(p);
});

it('T-TPL-C155-5 说明框中心与成品槽独立退场，倒播后复位', () => {
  const center = (frame: number) => 188 + annotatedSheetAt(frame).y - noteLift(frame);
  expect([299, 304, 305, 306, 307, 304, 299].map(center)).toEqual([188, 236, 268, 309, 352, 236, 188]);
  expect(noteLift(306)).toBe(68);
  expect(noteLift(210)).toBe(0);
});

it('T-TPL-C155-6 引线从槽边伸到说明框，原料放大和倒放不改变两端位置', () => {
  for (const vertical of [false, true]) for (const target of [1, 2, 3, 4]) {
    const pose = (f: number, detail = '说明') => {
      const p = noteAt(f, vertical, target, detail);
      return annotationPose(f, vertical, p, noteLift(f) / p.zoom);
    };
    expect(pose(184).opacity).toBe(0);
    expect(pose(187).opacity).toBe(.5);
    expect(pose(190).opacity).toBe(1);
    expect(pose(210, ' ').opacity).toBe(0);
    const zoom = target === 4 ? 1 : 85 / 53.5;
    for (const f of [185, 190, 210, 304, 305, 306, 307, 306.21875]) {
      const p = pose(f);
      expect(p.startX * zoom).toBeCloseTo(vertical ? 0 : 42);
      expect(p.startY * zoom).toBeCloseTo(vertical ? -42 : 0);
      expect(p.startX + Math.cos(p.angle) * p.length).toBeCloseTo(vertical ? 0 : Math.max(44 / zoom, p.x));
      expect(p.startY + Math.sin(p.angle) * p.length).toBeCloseTo(vertical ? p.y + 37 * p.scale : p.y);
    }
    expect(pose(306).y * zoom).toBeCloseTo(vertical ? -94 : 68);
    expect(pose(210).length * zoom).toBeCloseTo(vertical ? 15 : 23);
    expect(pose(210).angle).toBe(vertical ? -Math.PI / 2 : 0);
  }
});

it('T-TPL-C155-3 双语预设、动态模糊持久化和 325 帧时长', () => {
  expect(manifest.params!.filter((p) => p.controlsMotionBlur)).toMatchObject([{ key: 'motionBlur', default: true }]);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ pointAt: 4, leader: false }, { pointAt: 4, leader: true }, { pointAt: 2, leader: true }]);
    for (const p of presets) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(325);
});

it('T-TPL-C155-7 白格低对比度首尾、灰底轨迹和退场分离', () => {
  expect(paperTop(2.5)).toBeGreaterThan(360);
  expect(paperTop(3.4375)).toBeLessThan(360);
  expect([4, 5, 19, 20, 304, 305, 306, 307].map(paperTop)).toEqual([334, 281, 2, 0, 31, 63, 104, 148]);
  expect(paperTop(317.5625)).toBeLessThan(360);
  expect(paperTop(318.5)).toBeGreaterThan(360);
  expect(sheetTravel(305) + 188).toBe(302);
  expect(coverOpacity(1)).toBe(0);
  expect(coverOpacity(0)).toBe(1);
  expect(coverOpacity(.52)).toBeLessThan(.35);
});

it('T-TPL-C155-8 说明框首拍只露出右侧窄条，物品随开关恢复原朝向', () => {
  const p = noteAt(158, false, 4, '说明');
  const a = annotationPose(158, false, p, 0);
  expect(Math.abs(320 + p.x + a.x + 218 - 291)).toBeLessThan(1);
  expect(65 + a.clipOffset).toBeCloseTo(a.x);
  expect(iconPose('minecraft:diamond', false, true).size).toBe(42.5);
  expect(iconPose('minecraft:crossbow', true, false).angle).toBe(0);
  expect(iconPose('minecraft:crossbow', true, true).angle).toBe(62);
});
