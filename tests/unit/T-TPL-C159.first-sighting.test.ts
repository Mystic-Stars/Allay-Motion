import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { compactInk } from '../../packages/templates/first-sighting/src/heading';
import { CUES, SEG, pose, titleRow } from '../../packages/templates/first-sighting/src/layout';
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
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60) + 1).toBe(328);
    }
  }
});
it('T-TPL-C159-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C159-5 首尾和 328 个解码帧一一对应，标题分字长大，底线先慢后快', () => {
  const win = overlayWindows(60, 95 / 60, 190 / 60, .7);
  for (let i = 0; i < 328; i++) expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i, 8);
  const widths = Array.from('NEW DISCOVERY NAME', c => c === ' ' ? 5.4 : c === 'I' ? 13.08 : 21.8);
  for (const [f, width] of [[30, 5], [35, 78], [40, 198], [45, 314], [54, 434], [65, 417]] as const) {
    const row = titleRow(f, widths);
    const last = row.at(-1)!;
    expect(last.x + last.sx * 10.9 - row[0]!.x + row[0]!.sx * 10.9).toBeCloseTo(width, 5);
  }
  expect(pose(51).bottom * 335).toBeCloseTo(17);
  expect(pose(53).bottom * 335).toBeCloseTo(83);
  expect(titleRow(90, [])).toEqual([]);
});
it('T-TPL-C159-6 重复行压缩保持横笔和透明字腔，非游戏字体保留原行', () => {
  const source = { width: 3, height: 7, data: new Uint8Array(21).fill(1) };
  for (const i of [4, 7, 10, 13, 16]) source.data[i] = 0;
  expect(compactInk(source, false)?.h).toBe(7);
  const result = compactInk(source, true)!;
  expect(result.h).toBe(5);
  expect(result.pixels[7]).toBe(0);
  expect(result.pixels[13]).toBe(1);
});
