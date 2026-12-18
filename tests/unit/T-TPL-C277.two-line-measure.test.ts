import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/two-line-measure/src/layout';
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
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(296);
    }
  }
});
it('T-TPL-C277-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
