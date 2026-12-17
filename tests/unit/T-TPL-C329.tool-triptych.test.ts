import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/tool-triptych/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/tool-triptych/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C329-1 圆幕半径先扩后收', () => {
  for (const [f, r] of [[10, 48.5], [20, 164.2], [30, 275.5], [40, 333.7], [175, 364.1], [182, 319.5], [190, 198.3], [194, 85], [195, 62]] as const) {
    expect(Math.abs(pose(f).radius - r)).toBeLessThan(.5);
  }
  for (const f of [1, 2, 3]) expect(pose(f).opacity).toBeCloseTo(pose(199 - f).opacity);
  expect(pose(2).opacity).toBeCloseTo(.66);
  expect(pose(199).radius).toBe(0);
});
it('T-TPL-C329-2 中板先进入，左右板先消散', () => {
  expect([0, 1, 2].map(i => 54 + pose(40, i).y)).toEqual([199, 146, 308]);
  expect([33, 34, 35, 37, 40].map(f => 54 + pose(f, 1).y)).toEqual([262, 227, 204, 174, 146]);
  expect([0, 1, 2].map(i => 54 + pose(81, i).y)).toEqual([61, 59, 67]);
  expect([0, 1, 2].map(i => 54 + pose(105, i).y)).toEqual([54, 54, 54]);
  expect(pose(40, 0).letters).toBeGreaterThan(0);
  expect(pose(40, 1).letters).toBe(0);
  expect(pose(40, 2).letters).toBe(0);
  expect(pose(28).title).toBeCloseTo(2 / 7);
  expect(pose(35).tag).toBeCloseTo(5 / 9);
  expect(pose(40, 1).y).toBeLessThan(pose(40, 0).y);
  expect(pose(40, 2).y).toBeGreaterThan(pose(40, 0).y);
  expect(pose(181, 1).tile).toBeLessThan(pose(181, 2).tile);
});
it('T-TPL-C329-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).toMatchObject({ tag: 'LEGENDARY', title: 'WEAPONS', label1: 'HIVEMIND', name1: 'SWORD', label2: "DAWN'S", name2: 'BOW', label3: 'RUIN', name3: 'VANDAL' });
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(200);
    }
  }
});
it('T-TPL-C329-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C329-5 三栏位置不随菱孔下沉，外栏先透光，中栏最后合拢', () => {
  for (let i = 0; i < 3; i++) {
    for (let f = 174; f <= 197; f += .5) {
      const p = pose(f, i);
      expect(p.y).toBe(0);
      expect(p.roll).toBe(0);
      expect(p.outer).toBeGreaterThanOrEqual(p.inner);
    }
  }
  expect(pose(174, 0).outer).toBe(0);
  expect(pose(175, 2).outer).toBeGreaterThan(0);
  expect(pose(182, 0)).toMatchObject({ outer: 10, inner: .3 });
  expect(pose(185, 1).outer).toBeCloseTo(1.5);
  expect(pose(189, 1).inner).toBeCloseTo(2);
  expect(pose(192, 1).inner).toBeCloseTo(10);
  expect(pose(192, 2).inner).toBeGreaterThan(18.2);
  expect(pose(197, 1).inner).toBeGreaterThan(18.2);
});

it('T-TPL-C329-6 主副标题从右收字，左沿同时向中间移动', () => {
  expect(pose(22).title).toBeCloseTo(1 / 7);
  expect(pose(28).titleLeft).toBe(275);
  expect(pose(51).title).toBe(1);
  expect(pose(173).tag).toBeCloseTo(8 / 9);
  expect(pose(174).title).toBeCloseTo(6 / 7);
  expect(pose(185)).toMatchObject({ titleLeft: 267, tagLeft: 300 });
  expect(pose(190).title).toBeCloseTo(1 / 7);
  expect(pose(193).title).toBe(0);
});
