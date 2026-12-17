import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/first-sighting/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/first-sighting/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C159-1 先伸上横线，标题从左向右展开再轻微回落', () => {
  expect(pose(20).top).toBe(190);
  expect(pose(35, 0).pop).toBeGreaterThan(0);
  expect(pose(35, 1).pop).toBe(0);
  expect(pose(54).spread).toBeGreaterThan(pose(65).spread);
});
it('T-TPL-C159-2 底线跟随地名，末段原地渐隐', () => {
  expect(pose(50).bottom).toBe(0);
  expect(pose(95).bottom).toBe(1);
  expect(pose(295).alpha).toBeCloseTo(.725);
  expect(pose(300).alpha).toBeCloseTo(.6);
  expect(pose(321).alpha).toBe(0);
});
it('T-TPL-C159-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(328);
    }
  }
});
it('T-TPL-C159-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
