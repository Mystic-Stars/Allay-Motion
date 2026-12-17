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
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(328);
    }
  }
});
it('T-TPL-C168-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
