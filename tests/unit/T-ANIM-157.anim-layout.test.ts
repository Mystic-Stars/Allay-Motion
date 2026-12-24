import { expect, test } from 'vitest';
import { AnimLayoutPatchSchema, AnimLayoutSchema, DEFAULT_ANIM_AREAS, defaultAnimLayout } from '../../apps/desktop/src/shared/anim-layout';

test('T-ANIM-157 没有记录过时是默认布局，每次都是新的一份', () => {
  const a = AnimLayoutSchema.parse({});
  expect(a).toEqual(defaultAnimLayout());
  a.areas.layout.width = 500;
  expect(defaultAnimLayout().areas.layout.width).toBe(DEFAULT_ANIM_AREAS.layout.width);
});

test('T-ANIM-157 坏的字段单独换成默认值，别的留着', () => {
  const v = AnimLayoutSchema.parse({ workspace: 'sculpt', layerTab: 'look', areas: { animate: { width: 9999, outline: 0.5, tracks: 'yes', timeline: 400 } } });
  expect(v.workspace).toBe('layout');
  expect(v.layerTab).toBe('look');
  expect(v.areas.animate).toEqual({ ...DEFAULT_ANIM_AREAS.animate, outline: 0.5, timeline: 400 });
  expect(v.areas.code).toEqual(DEFAULT_ANIM_AREAS.code);
});

test('T-ANIM-157 经 IPC 改设置时不认识的工作区和字段被拒绝', () => {
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), workspace: 'model' }).success).toBe(true);
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), workspace: 'sculpt' }).success).toBe(false);
  expect(AnimLayoutPatchSchema.safeParse({ ...defaultAnimLayout(), nope: 1 }).success).toBe(false);
});
