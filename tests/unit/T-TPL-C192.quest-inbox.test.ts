import { frameCount } from '../../packages/engine/src/frames';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, itemPose, pose, titleLetter } from '../../packages/templates/quest-inbox/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/quest-inbox/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C192-1 物品格先弹，说明越过下裁切线', () => {
  expect([20, 30, 40, 55, 84].map(f => pose(f).x)).toEqual([403, 346, 319, 310, 315]);
  expect(pose(15).pop).toBeGreaterThan(pose(15).icon);
  expect(pose(41).y).toBeGreaterThan(31);
  expect(pose(62).y).toBe(11);
});
it('T-TPL-C192-2 通知栏过冲再滑出画面', () => {
  expect(pose(55).x).toBeLessThan(pose(84).x);
  expect(pose(226).x).toBeGreaterThan(640);
});
it('T-TPL-C192-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const seconds = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(seconds * 60).toBeCloseTo(237, 8);
      expect(frameCount(seconds, 60)).toBe(238);
    }
  }
});
it('T-TPL-C192-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
it('T-TPL-C192-5 底板第七帧进入，弹开的格子与底板分开量取', () => {
  expect(pose(6).panel).toBeGreaterThanOrEqual(640);
  expect([7, 10, 15, 17, 20, 84].map(f => pose(f).panel)).toEqual([626, 561, 485, 464, 439, 350]);
  expect([14, 15, 16, 17].map(f => pose(f).x)).toEqual([484, 462, 447, 434]);
  expect(pose(12).pop).toBe(0);
  expect(pose(13).icon).toBeGreaterThan(0);
  expect(pose(20).iconX).toBeGreaterThan(pose(30).iconX);
  expect(pose(46).y - 8.75).toBeGreaterThan(29.5);
  expect(pose(47).y - 8.75).toBeLessThan(29.5);
});
it('T-TPL-C192-6 退场加速，末段仍有格子的四像素边沿', () => {
  expect([213, 216, 218, 220, 222, 223, 224, 225].map(f => pose(f).x)).toEqual([392, 423, 450, 487, 536, 567, 602, 636]);
  expect(pose(223.5).x).toBe(584.5);
});

it('T-TPL-C192-7 标题逐字落下，红石和独立底影能乱序回取', () => {
  expect(titleLetter(17, 0)).toEqual({ rise: 0, scale: 1 });
  expect(titleLetter(20, 9).rise).toBeGreaterThan(titleLetter(20, 7).rise);
  expect(titleLetter(40, 12).rise).toBeCloseTo(3.866667, 4);
  expect(titleLetter(49, 12)).toEqual({ rise: 0, scale: 1 });
  const settled = itemPose(pose(120), true);
  expect(settled.x).toBeCloseTo(23.7);
  expect(settled.shadowX).toBeCloseTo(-5.3);
  expect(settled.sy / settled.sx).toBeGreaterThan(1.3);
  expect(itemPose(pose(120), false)).toMatchObject({ x: 32, sx: 1, sy: 1 });
  expect(Number.isFinite(itemPose(pose(12), true).shadowY)).toBe(true);
  expect(itemPose(pose(120), true)).toEqual(settled);
});
