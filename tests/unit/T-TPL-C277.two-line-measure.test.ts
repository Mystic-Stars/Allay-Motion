import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, notePose, pose, titlePose, visibleAt } from '../../packages/templates/two-line-measure/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/two-line-measure/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C277-1 从右揭开后往下退出', () => {
  expect(pose(20).left).toBe(118);
  expect(pose(268).top).toBe(43);
  expect(pose(293).top).toBeGreaterThan(360);
});
it('T-TPL-C277-2 说明逐条升起', () => {
  expect([0, 1, 2].map(i => pose(70, i).note)).toEqual([1, 1, 0]);
  expect(pose(20).note).toBe(0);
  expect(pose(30).note).toBeGreaterThan(0);
  expect(pose(100, 2).note).toBe(1);
});
it('T-TPL-C277-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(duration * 60).toBeCloseTo(295, 9);
      expect(1 + Math.round(duration * 60)).toBe(296);
    }
  }
});
it('T-TPL-C277-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C277-5 默认按解码序号对齐，两端各留一帧', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let frame = 294; frame >= 1; frame--) {
    expect(refFrameAt(frame / 60, win, SEG)).toBeCloseTo(frame, 8);
    expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(frame, 8);
  }
});

it('T-TPL-C277-6 右缘从首个可见帧打开，退场弧顶按真实速度通过画面', () => {
  expect([0, 1, 292, 293, 295].map(visibleAt)).toEqual([false, true, true, false, false]);
  expect([1, 5, 8, 26, 32].map(f => pose(f).left)).toEqual([633, 584, 498, 35, -20]);
  expect([275, 280, 284, 288, 292].map(f => pose(f).top)).toEqual([109, 188, 274, 332, 357]);
  expect(pose(140)).toMatchObject({ x: 468, y: 193, tagX: 0, tag: 1 });
});
it('T-TPL-C277-7 两行字错开弹起，说明从左到右依次显字，金签同时向右滑动', () => {
  expect(titlePose(28, 1, 0, 4).scale).toBe(0);
  expect(titlePose(30, 0, 3, 4).scale).toBeGreaterThan(.6);
  expect(titlePose(30, 1, 0, 4).scale).toBeGreaterThan(0);
  expect(titlePose(30, 1, 1, 4).scale).toBe(0);
  expect(titlePose(140, 1, 3, 4).y).toBe(160);
  expect(pose(50).tagX).toBe(-16);
  for (const [i, f] of [27, 56, 89].entries()) {
    expect(notePose(f, i, 0, 13)).toBe(0);
    expect(notePose(f + 3, i, 0, 13)).toBeGreaterThan(.5);
    expect(notePose(f + 3, i, 12, 13)).toBe(0);
    expect(notePose(f + 20, i, 12, 13)).toBe(1);
  }
});
