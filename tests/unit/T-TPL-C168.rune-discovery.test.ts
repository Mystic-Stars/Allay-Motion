import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/rune-discovery/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rune-discovery/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C168-1 线、菱形、上行依次亮起', () => {
  expect(pose(20)).toMatchObject({
    span: 36,
    size: 0,
    top: 0
  });
  expect(pose(30).size).toBeGreaterThan(0);
  expect(pose(35).top).toBeLessThan(pose(35).bottom);
});
it('T-TPL-C168-2 转正之后保持，最后整体淡出', () => {
  expect(pose(44).turn % 90).toBeCloseTo(40.8);
  expect(pose(53).turn % 90 - 90).toBeCloseTo(-11.5);
  expect(pose(90)).toMatchObject({
    turn: 225,
    top: 1,
    bottom: 1
  });
  expect(pose(300).fade).toBeCloseTo(.53);
  expect(pose(327).fade).toBe(0);
});
it('T-TPL-C168-3 双语预设可往返，默认总帧数和参考片一致', () => {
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
        .toEqual([85, 187, 55].map(frames => frames / 60));
      expect(Math.ceil((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60 - 1e-6) + 1).toBe(328);
    }
  }
});
it('T-TPL-C168-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C168-5 线光首帧、上下字碎片和片尾按实际帧号对齐', () => {
  const w = overlayWindows(60, 85 / 60, 187 / 60, 55 / 60);
  expect(w.duration * 60).toBeCloseTo(327, 8);
  for (const f of [18, 19, 27, 30, 85, 272, 315, 326, 327]) {
    expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 8);
  }
  expect(pose(18.49)).toMatchObject({ span: 0, beamAlpha: 0 });
  expect(pose(19)).toMatchObject({ span: 22, beamAlpha: .33 });
  expect(pose(22).beamAlpha).toBe(1);
  expect(pose(26).bottom).toBe(0);
  expect(pose(27).bottom).toBeGreaterThan(0);
  expect(pose(29).top).toBe(0);
  expect(pose(30).top).toBeGreaterThan(0);
  for (let f = 273; f <= 327; f++) expect(pose(f).fade).toBeLessThan(pose(f - 1).fade);
  expect(pose(326).fade).toBeCloseTo(.018, 6);
  expect(pose(327).fade).toBe(0);
});
