import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/artifact-sigil-card/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/artifact-sigil-card/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C280-1 菱形网由内向外打开', () => {
  expect(pose(10).radius).toBe(253);
  expect(pose(12).y).toBeLessThan(0);
  expect(pose(44).tilt).toBeLessThan(0);
});
it('T-TPL-C280-2 收尾放大闪白后归零', () => {
  expect(pose(175).zoom).toBeGreaterThan(1.2);
  expect(pose(178).fade).toBe(0);
});
it('T-TPL-C280-3 双语预设可往返，180 帧参考内容后单留透明端点', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(180);
    }
  }
});
it('T-TPL-C280-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C280-5 开口、光带转向和低亮尾帧按解码序号对齐', () => {
  expect(pose(3).radius).toBeLessThan(0);
  expect([4, 7, 8, 9].map(f => pose(f).radius)).toEqual([39, 135, 177, 220]);
  expect(pose(20).direction).toBeCloseTo(Math.PI / 2);
  expect(pose(89).direction).toBeCloseTo(39 * Math.PI / 180);
  expect(pose(22).tagX).toBe(-8);
  expect(pose(89).tagX).toBe(0);
  expect([178, 179, 180].map(f => pose(f).light)).toEqual([.105, .021, 0]);
  const w = overlayWindows(60, 63 / 60, 97 / 60, 20 / 60);
  for (const f of [4, 9, 173, 178, 179, 180]) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 6);
});
