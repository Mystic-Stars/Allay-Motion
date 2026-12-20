import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, useBlockHeading, FIRST_INK, inkTiming, bodyDrift } from '../../packages/templates/rolling-checklist/src/layout';
import { fontOf } from '../../packages/templates/_lib/src/gui-kit';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rolling-checklist/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C285-1 落入时双轴收紧，标题出现后展开至 258 像素', () => {
  expect(pose(21).visible).toBe(false);
  expect(pose(21.25).visible).toBe(false);
  expect(pose(21.75).visible).toBe(true);
  expect(pose(22).visible).toBe(true);
  expect(pose(24).rightY + 52.3).toBeCloseTo(30, 0);
  expect(pose(64).halfW).toBeCloseTo(84.642, 3);
  const open = pose(100);
  expect(open.halfW * 2 + (open.rightSlope - open.leftSlope) * 40).toBeCloseTo(259, 0);
  expect(pose(110).crest).toBe(-58);
  expect(pose(210).crest).toBe(17);
});
it('T-TPL-C285-2 收轴先于升离，退出后保留第 316 帧尾音', () => {
  const closed = pose(283);
  expect(closed.halfW).toBeLessThan(21.5);
  expect(closed.y).toBeGreaterThan(60);
  expect(pose(313).visible).toBe(true);
  expect(pose(313.25).visible).toBe(true);
  expect(pose(313.75).visible).toBe(false);
  expect(pose(314).visible).toBe(false);
  expect(CUES).toContain(316);
});

it('T-TPL-C285-5 四边独立插值，峰值平台覆盖第 100 帧', () => {
  expect(pose(22)).toMatchObject({ left: 303, right: 341, top: 0, bottom: 8 });
  expect(pose(63.25).left).toBeCloseTo(240.4375);
  expect(pose(63.5).left).toBe(237);
  expect(pose(100)).toMatchObject({ left: 190, right: 449, top: 10, bottom: 115 });
  expect(pose(312)).toMatchObject({ left: 304, right: 343, top: 0, bottom: 29 });
  const areas = Array.from({ length: 291 }, (_, i) => {
    const p = pose(i + 22);
    return (p.right - p.left + 1) * (p.bottom - p.top + 1);
  });
  expect(Math.max(...areas)).toBe(27560);
  expect(areas.indexOf(27560) + 22).toBe(99);
  expect(areas.findIndex((area, i) => i % 2 === 0 && area === 27560) + 22).toBe(100);
});

it('T-TPL-C285-6 逐字首帧与木轴揭开的次序', () => {
  expect(FIRST_INK[0]).toEqual([65, 63, 60, 54, 56, 60, 62, 65, 67]);
  expect(FIRST_INK[1].filter(Boolean)).toEqual([67, 65, 64, 63, 62, 62, 63, 64, 65, 66, 67, 68, 69, 71, 71, 72]);
  expect(FIRST_INK[2]).toEqual([74, 75, 76, 77, 77, 78, 79, 80, 81]);
  expect(inkTiming(0, 0)).toEqual({ first: 65, age: 12 });
  expect(inkTiming(0, 4)).toEqual({ first: 56, age: 0 });
});

it('T-TPL-C285-3 两种语言加载两组预设，参数可保存，默认 332 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"title": "OBJECTIVE", "line1": "Description of the", "line2": "objective"});
    const title = String(a!.title), font = fontOf(a!.titleFont);
    expect(useBlockHeading(title, font)).toBe(true);
    expect(useBlockHeading('OTHER', font)).toBe(false);
    expect(useBlockHeading(title, { ...font, italic: true })).toBe(false);
    expect(useBlockHeading(title, { ...font, family: 'minecraft:uniform' })).toBe(false);
    expect(fontOf(a!.font).bold).toBe(true);
    expect(b).toMatchObject({"ink": "#263956", "paper": "#DBCFB1"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60) + 1).toBe(332);
  }
});

it('T-TPL-C285-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [24, 36, 52, 61, 66, 75, 85, 114, 156, 202, 265, 275, 282, 304, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C285-7 说明各行独立运动，空白期没有字面漂移', () => {
  expect(bodyDrift(45)).toEqual([0, 0, 0]);
  expect(bodyDrift(100)[2]).toBeCloseTo(1);
  expect(bodyDrift(156)[0]).toBeCloseTo(0.89);
  expect(bodyDrift(156)[1]).toBeCloseTo(0.38);
  expect(bodyDrift(230)[2]).toBeCloseTo(0.47);
  expect(bodyDrift(280)).toEqual([0, 0, 0]);
});

it('T-TPL-C285 原片已有空尾，末段按相邻帧间隔计时，保留最后一次可见曝光', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(win.duration * 60).toBeCloseTo(331, 9);
  expect(SEG.outEnd).toBe(330);
  for (const f of [22, 54, 65, 81, 245, 274, 313, 314, 316, 330]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  }
  expect(pose(313.25).visible).toBe(true);
  expect(pose(313.75).visible).toBe(false);
  expect(pose(SEG.outEnd).visible).toBe(false);
});
