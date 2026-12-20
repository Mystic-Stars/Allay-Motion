import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/round-exit-slip/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/round-exit-slip/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C167-1 图标缩小转正，角标底板放大到位', () => {
  expect(pose(3).size).toBeGreaterThan(2);
  expect(pose(15).turn).toBe(22);
  expect(pose(40)).toMatchObject({
    turn: 0,
    size: 1,
    stamp: 1
  });
});
it('T-TPL-C167-2 边缘红光和尖角遮罩分别消失', () => {
  expect(pose(160).cut).toBeLessThan(pose(155).cut);
  expect(pose(171).fog).toBe(0);
  expect(pose(176).cut).toBeLessThan(0);
});
it('T-TPL-C167-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect([Number(p.inDuration), Number(p.hold), Number(p.outDuration)])
        .toEqual([45, 97, 63].map(frames => frames / 60));
      expect(Math.ceil((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60 - 1e-6) + 1).toBe(206);
    }
  }
});
it('T-TPL-C167-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C167-5 角落先退，底尖残光到 f179，f180–205 全空', () => {
  const w = overlayWindows(60, .75, 97 / 60, 63 / 60);
  expect(w.duration * 60).toBeCloseTo(205, 8);
  for (const f of [7, 35, 142, 162, 170, 179, 180, 204]) {
    expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 8);
  }
  expect(pose(7).titleScale).toBeLessThan(.7);
  expect(pose(50).titleScale).toBe(1);
  expect(pose(162).cut).toBe(53);
  expect(pose(171).fog).toBe(0);
  expect(pose(179).ember).toBeGreaterThan(0);
  for (let f = 180; f <= 205; f++) {
    expect(pose(f)).toMatchObject({ fog: 0, ember: 0 });
    expect(pose(f).cut).toBeLessThan(0);
  }
});
