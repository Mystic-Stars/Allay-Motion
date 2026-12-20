import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, titleLayout, vacancyLayout } from '../../packages/templates/roster-application/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/roster-application/manifest.json', import.meta.url), 'utf8',
)));

it('T-TPL-C221-1 空队与满队都保留凹槽边界', () => {
  expect(pose(84, 0).centres).toEqual(pose(84, 3).centres);
  expect(pose(84, 0).faces[0]).toBe(63.5);
  expect(pose(84, 9).centres).toHaveLength(10);
  expect(pose(84, 9).centres[9]! + pose(84, 9).step / 2).toBeCloseTo(338.9);
});

it('T-TPL-C221-2 f74 旧成员弹入，f77 新人确认，三帧间隔保持到峰值', () => {
  for (const current of [0, 3, 9]) {
    expect(pose(76, current)).toMatchObject({ count: current, joining: 0 });
    expect(pose(77, current).count).toBe(current + 1);
    expect(pose(77, current).joining * 44).toBeCloseTo(2);
  }
  expect(pose(73).previous).toBe(0);
  expect(pose(74).previous).toBe(pose(77).joining);
  expect(pose(80).joining * 44).toBeCloseTo(37.8);
  expect(pose(84).previous * 44).toBeCloseTo(51.1);
  expect(pose(87).joining).toBe(pose(84).previous);
  expect(pose(88).joining).toBeLessThan(pose(87).joining);
  expect(pose(115).joining).toBe(1);
  expect(pose(5).x).toBe(-346.2);
  expect(pose(12).x).toBe(-206.8);
  expect(pose(92).gleam).toBe(248);
  expect(pose(187).x).toBe(-354.7);
  expect(pose(188).x).toBeLessThan(-380);
});

it('T-TPL-C221-3 双语预设可回读，默认时长匹配 193 帧', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    const [normal, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(normal).toMatchObject({ ...refDurations(SEG), background: false });
    expect(alternate).toMatchObject({ current: 0, showPointer: false });
    expect(normal).not.toEqual(alternate);
    for (const p of [normal, alternate]) expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
  }
  const d = refDurations(SEG);
  const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(193);
  for (const f of [1, 6, ...CUES, 148, 186, 191]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C221-4 变速后事件可逆，跳帧与逆序一致', () => {
  const win = overlayWindows(30, .25, 7, .9);
  const frames = [...CUES, 74, 77, 84, 87, 187, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const before = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.reverse().map(sample).reverse()).toEqual(before);
});

it('T-TPL-C221-5 现有人数只限制旧成员，空队也能设置新人皮肤并按开关编辑姓名', () => {
  const rule = (key: string) => manifest.params!.find(d => d.key === key)!.visibleWhen;
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (const seat of sizes) {
    expect(rule(`skin${seat}`)).toEqual({ key: 'current', in: sizes.slice(seat - 1) });
  }
  expect(rule('skin')).toBeUndefined();
  expect(rule('name')).toEqual({ key: 'showName', equals: true });
  expect(rule('showName')).toBeUndefined();
});

it('T-TPL-C221-6 题签基线和禁用环以停稳坐标定位，满员时符号不侵入分隔线', () => {
  expect(titleLayout(110)).toEqual({ x: 41.05, y: 48.65, scaleX: 1, scaleY: .976 });
  expect(titleLayout(254).scaleX).toBe(.5);
  for (let current = 0; current <= 9; current++) {
    const { step } = pose(68, current);
    const { dx, dy } = vacancyLayout(step);
    expect(dx * 13).toBeLessThan(step - 6.5);
    expect(dy * 13).toBeCloseTo(34.58);
    if (current <= 4) expect(dx * 13).toBeCloseTo(33.93);
  }
  expect([82,90,102,114].map(f => pose(f).gleam)).toEqual([108,217,322,381]);
});
