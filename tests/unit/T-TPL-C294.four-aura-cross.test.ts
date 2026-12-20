import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, exhibitAt, pose } from '../../packages/templates/four-aura-cross/src/layout';
import { headingAlpha } from '../../packages/templates/four-aura-cross/src/heading';
import { blurredItem } from '../../packages/templates/four-aura-cross/src/defocus';

it('T-TPL-C294-5 棋盘先变暗，字面在第 17 帧露出上缘，失焦时底色仍未退完', () => {
  expect(pose(1).alpha).toBeCloseTo(.068);
  expect(pose(17).title - 21).toBe(1);
  expect(pose(24).title - 21).toBe(17);
  expect(pose(40).title - 21).toBe(36);
  expect(pose(158).alpha).toBeCloseTo(.865);
  expect(pose(168).alpha).toBeCloseTo(.271);
  expect([0, 1, 2, 3].map(i => pose(90, i).y)).toEqual([0, 1, 11, 18]);
});

it('T-TPL-C294-6 展示体保留 A、P、O 的内孔和字距', () => {
  const data = headingAlpha();
  const ink = (x: number, y: number) => data[(41 - y) * 276 + x - 182];
  for (const x of [226, 273, 319, 367, 414]) expect(ink(x, 15)).toBe(0);
  for (const x of [297, 344, 390]) {
    expect(ink(x, 3)).toBe(255);
    expect(ink(x, 11)).toBe(0);
  }
  expect(ink(297, 17)).toBe(255);
  expect(ink(390, 17)).toBe(0);
});

it('T-TPL-C294-7 彩色失焦不让透明像素污染轮廓，高分辨率贴图的模糊范围不变', () => {
  const make = (side: number) => {
    const pixels = new Uint8Array(side * side * 4);
    for (let i = 0; i < side * side; i++) pixels.set(i % side < side / 2 ? [255, 0, 0, 255] : [0, 0, 255, 0], i * 4);
    return blurredItem(pixels, side, side);
  };
  const a = make(16), b = make(128);
  expect(a.pixels).toEqual(b.pixels);
  const edge = 4 * ((a.side / 2) * a.side + a.side / 2);
  expect([...a.pixels.slice(edge, edge + 3)]).toEqual([255, 0, 0]);
  expect(a.pixels[edge + 3]).toBeGreaterThan(80);
  expect(a.pixels[edge + 3]).toBeLessThan(128);
});
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/four-aura-cross/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C294-1 四个光域由外向内漂移', () => {
  expect(pose(8, 0).x).toBeLessThan(pose(88, 0).x);
  expect(pose(88, 3).x).toBe(193);
});
it('T-TPL-C294-2 景深与退场各自变化', () => {
  expect(pose(27).focus).toBeGreaterThan(.9);
  expect(pose(158).focus).toBeLessThan(.6);
  expect(pose(166).focus).toBeCloseTo(.06);
  expect(pose(169).alpha).toBe(0);
});
it('T-TPL-C294-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60) + 1).toBe(175);
    }
  }
});
it('T-TPL-C294-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C294-8 只镜像重锤，四件物品按独立尺寸漂浮并在第 169 帧清空', () => {
  const parts = [0, 1, 2, 3].map(i => exhibitAt(88, i));
  expect(parts.map(p => p.size)).toEqual([137, 195, 159, 127]);
  expect(parts.map(p => p.mirrored)).toEqual([true, false, false, false]);
  expect(exhibitAt(150, 1).roll).toBeGreaterThan(exhibitAt(132, 1).roll);
  expect(exhibitAt(88, 1)).toEqual(parts[1]);
  for (let f = 169; f <= 174; f++) expect(pose(f).alpha).toBe(0);
});
