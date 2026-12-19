import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt, refDurations } from '../../packages/templates/_lib/src/ref-track';
import { emeraldPose } from '../../packages/templates/suspended-caption/src/emerald';
import { CUES, SEG, captionPose, pose } from '../../packages/templates/suspended-caption/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/suspended-caption/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C112-1 两次侧翻分别经过第 30、58 帧，字与物共同长大', () => {
  expect(pose(30).pitch).toBe(90);
  expect(pose(47).pitch).toBe(180);
  expect(emeraldPose(146).axis).toBeCloseTo(-50.64);
  expect(pose(58).pitch).toBe(270);
  expect(pose(48).size).toBeCloseTo(.59);
  expect(pose(146).size).toBe(1);
});
it('T-TPL-C112-2 尾部加速缩小，首末不见', () => {
  expect([pose(1).size, pose(262).size]).toEqual([0, 0]);
  expect(pose(250).size).toBeGreaterThan(pose(257).size);
  expect(CUES).toEqual([46, 255]);
});
it('T-TPL-C112-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(p).toMatchObject({ ...refDurations(SEG), item: 'minecraft:emerald', emeraldTint: 1 });
      const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
      expect(win.duration * 60).toBeCloseTo(265, 10);
      expect(frameCount(win.duration, 60)).toBe(266);
      for (let i = 265; i >= 0; i--) {
        expect(refFrameAt(frameTime(i, 60, win.duration), win, SEG)).toBeCloseTo(i, 9);
      }
    }
  }
});
it('T-TPL-C112-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
it('T-TPL-C112-5 两次侧缘之间为宽面，长轴平滑越过竖直', () => {
  expect([30, 47, 58].map(f => emeraldPose(f).turn)).toEqual([90, 180, 270]);
  expect([30, 36, 47, 58, 80, 150, 214].map(f => emeraldPose(f).axis)).toEqual([-144, -156, -109, -63.9, -40.5, -51.6, -59.9]);
  for (let f = 28; f < 90; f++) {
    expect(emeraldPose(f + 1).turn).toBeGreaterThan(emeraldPose(f).turn);
    expect(Math.abs(emeraldPose(f + 1).axis - emeraldPose(f).axis)).toBeLessThan(13);
  }
  expect(pose(9).size).toBeGreaterThan(0);
  expect(emeraldPose(63).x).toBeGreaterThan(emeraldPose(47).x);
  expect(emeraldPose(214).y).toBeGreaterThan(emeraldPose(80).y);
});
it('T-TPL-C112-6 空尾覆盖全部子帧，最后一点和两次侧翻保持在参考序号', () => {
  const d = refDurations(SEG);
  const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  for (const i of [0, 262, 263, 264, 265]) {
    const sizes = subframeTimes(i / 60, 8, 360, 60, win.duration).map(t => pose(refFrameAt(t, win, SEG)).size);
    expect(Math.max(...sizes)).toBe(0);
  }
  expect(pose(261).size).toBeCloseTo(.098);
  expect(pose(7).size).toBeCloseTo(.007, 6);
  expect(pose(9).size).toBeCloseTo(.013, 6);
  for (let f = 6; f <= 15; f++) expect(pose(f).size).toBeGreaterThan(pose(f - 1).size);
  expect(emeraldPose(58).thickness).toBe(277);
  expect(emeraldPose(150).breadth).toBeCloseTo(1.03);
  expect(emeraldPose(150).length).toBeGreaterThan(1.035);
  for (const frame of [30, 32, 46, 47, 58, 146, 215, 255, 261]) {
    expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(frame, 9);
  }
});
it('T-TPL-C112-7 N 在第 32 帧单独起笔，a 在第 47 帧尚未长满，基线无逐字振荡', () => {
  for (const f of [30, 31, 31.49]) expect(captionPose(f, 5, 12).pop).toBe(0);
  expect(captionPose(32, 5, 12).pop).toBeCloseTo(.32);
  expect(captionPose(32, 8, 89).pop).toBe(0);
  expect(captionPose(33, 8, 89).pop).toBeGreaterThan(0);
  expect(captionPose(47, 6, 38).pop).toBeCloseTo(.47);
  expect(captionPose(47, 0, -93).pop).toBe(1);
  const hold = captionPose(150, 5, 12);
  expect(hold.y).toBeCloseTo(82.65);
  expect(captionPose(150, 0, -93).y).toBe(hold.y);
  expect(captionPose(214, 0, -93).y).toBeLessThan(captionPose(214, 8, 89).y);
  expect(captionPose(150, 5, 12)).toEqual(hold);
});
