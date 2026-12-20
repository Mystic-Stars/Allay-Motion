import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, headingLayout, pose, seatLayout } from '../../packages/templates/oath-ring/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/oath-ring/manifest.json', import.meta.url), 'utf8',
)));

it('T-TPL-C220-1 两席相隔一帧弹出，最后一席到达峰值时边线闭合', () => {
  expect(pose(76, 2).seats).toEqual([0, 0]);
  expect(pose(77, 2).seats[0]).toBeGreaterThan(0);
  expect(pose(77, 2).seats[1]).toBe(0);
  expect(pose(78).seats[4]! * 53.7).toBeCloseTo(1);
  expect(pose(80).seats[3]! * 53.7).toBeCloseTo(46.4);
  expect(pose(87).edge).toBeLessThan(1);
  expect(pose(88).edge).toBe(1);
  expect(pose(88).seats[4]! * 53.7).toBeCloseTo(62);
  expect(pose(96).seats[4]! * 53.7).toBeCloseTo(56.8);
  expect(pose(112).seats).toEqual([1, 1, 1, 1, 1]);
});

it('T-TPL-C220-2 滑入、槽位中心、斜光与离场边缘跟随原片', () => {
  expect(pose(5).x + 402).toBeLessThan(-20);
  expect(pose(6).x + 402.3).toBeCloseTo(6.6);
  expect(pose(12).x).toBe(-254.7);
  expect(pose(68).x).toBe(0);
  expect(pose(90).gleam).toBe(188);
  expect(pose(110).gleam).toBe(397);
  expect(pose(180).x).toBe(-197.5);
  expect(pose(186).x + 402.3).toBeCloseTo(12.7);
  expect(pose(187).x + 402).toBeLessThan(-20);
  expect(seatLayout(5, 4)).toMatchObject({ centre: 360, face: 357.8 });
  expect(seatLayout(6, 5).width).toBeLessThan(seatLayout(6, 5).pitch);
});

it('T-TPL-C220-3 双语预设可回读，默认时长匹配 193 帧', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    const [normal, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(normal).toMatchObject({ ...refDurations(SEG), background: false });
    expect(alternate).toMatchObject({ count: 2 });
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

it('T-TPL-C220-4 变速后事件可逆，跳帧与逆序一致', () => {
  const win = overlayWindows(30, .25, 7, .9);
  const frames = [...CUES, 77, 78, 87, 88, 110, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const before = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.reverse().map(sample).reverse()).toEqual(before);
});

it('T-TPL-C220-5 末两席弹入也计入总人数，姓名与皮肤使用同一组席位', () => {
  const rule = (key: string) => manifest.params!.find(d => d.key === key)!.visibleWhen;
  // 单条规则只能看一个参数，优先按席位收起，关闭姓名时仍可预填在队成员。
  for (let seat = 1; seat <= 6; seat++) {
    const active = [2, 3, 4, 5, 6].filter(count => pose(112, count).seats.length >= seat);
    const when = seat <= 2 ? undefined : { key: 'count', in: active };
    expect(rule(`skin${seat}`)).toEqual(when);
    expect(rule(`name${seat}`)).toEqual(when);
  }
  expect(rule('showNames')).toBeUndefined();
});

it('T-TPL-C220-6 题签固定上移，实拍下边回收，六人槽位与斜光仍独立', () => {
  const title = headingLayout(131);
  expect(title).toEqual({ x: 24.2, y: 29.25, scaleX: 1, scaleY: .658 });
  expect(headingLayout(274).scaleX).toBe(.5);
  expect(headingLayout(274).scaleY).toBeCloseTo(title.scaleY / 2);
  for (const count of [2, 5, 6]) {
    for (let i = 0; i < count; i++) {
      const seat = seatLayout(count, i);
      expect(91.25 + seat.height / 2).toBeCloseTo(127.15);
      expect(Math.abs(seat.face - seat.centre) + seat.size * 62 / 53.7 / 2).toBeLessThan(seat.width / 2);
    }
  }
  expect(pose(96).gleam).toBe(275);
  expect(pose(114).gleam).toBe(418);
});
