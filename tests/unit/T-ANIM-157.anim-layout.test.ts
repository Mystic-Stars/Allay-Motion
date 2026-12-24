import { expect, test } from 'vitest';
import { AnimLayoutPatchSchema, AnimLayoutSchema, DEFAULT_ANIM_AREAS, defaultAnimLayout } from '../../apps/desktop/src/shared/anim-layout';
import { frameTimes } from '../../apps/desktop/src/shared/animation/time-view';

test('T-ANIM-157 没有记录过时是默认布局，每次都是新的一份', () => {
  const a = AnimLayoutSchema.parse({});
  expect(a).toEqual(defaultAnimLayout());
  a.areas.layout.width = 500;
  expect(defaultAnimLayout().areas.layout.width).toBe(DEFAULT_ANIM_AREAS.layout.width);
});

test('T-ANIM-157 坏的字段单独换成默认值，别的留着', () => {
  const v = AnimLayoutSchema.parse({ workspace: 'sculpt', areas: { animate: { layerTab: 'look', documentTab: 'nope', rows: 'some', width: 9999, outline: 0.5, tracks: 'yes', timeline: 400 } } });
  expect(v.workspace).toBe('layout');
  expect(v.areas.animate).toEqual({ ...DEFAULT_ANIM_AREAS.animate, layerTab: 'look', outline: 0.5, timeline: 400 });
  expect(v.areas.code).toEqual(DEFAULT_ANIM_AREAS.code);
});

test('T-ANIM-157 经 IPC 改设置时不认识的工作区和字段被拒绝', () => {
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), workspace: 'model' }).success).toBe(true);
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), workspace: 'sculpt' }).success).toBe(false);
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), nope: 1 }).success).toBe(false);
});

test('T-ANIM-157 曲线视图对准关键帧：占得够宽就不动，挤成一条线就铺开，单个时刻前后各看一秒', () => {
  expect(frameTimes(null, 85, [])).toBe(null);
  expect(frameTimes(null, 3, [0, 1])).toBe(null);
  const v = frameTimes(null, 85, [40, 41])!;
  expect(v.start).toBeCloseTo(39.88);
  expect(v.end).toBeCloseTo(41.12);
  expect(frameTimes(v, 85, [40, 41])).toBe(v);
  expect(frameTimes(null, 85, [10])).toEqual({ start: 9, end: 11 });
  expect(frameTimes({ start: 0, end: 2 }, 85, [40, 41])!.start).toBeGreaterThan(39);
});
