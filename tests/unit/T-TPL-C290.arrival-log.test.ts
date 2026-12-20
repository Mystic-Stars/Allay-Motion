import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { ARRIVALS, LINE, logAt, SEG, SOUNDS } from '../../packages/templates/arrival-log/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/arrival-log/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const names = (f: number, n = 14, rows = 10) => logAt(f, Array<number>(n).fill(LINE), rows).filter((p) => p.visible).map((p) => p.index + 1).reverse();

it('T-TPL-C290-1 原片停留时为第 5 到 14 名，三行预设倒拖至第二次加入只见两行', () => {
  expect(names(100)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  expect(names(100, 4, 3)).toEqual([2, 3, 4]);
  expect(names(10, 4, 3)).toEqual([1, 2]);
});

it('T-TPL-C290-2 换行消息只从窗口上沿裁切，最下行保持基线', () => {
  const poses = logAt(90, [LINE, LINE * 3, LINE], 2);
  expect(poses[0]!.y + LINE).toBeCloseTo(344);
  expect(poses[1]!.y).toBeLessThan(poses[1]!.top);
  expect(poses[2]!.visible).toBe(false);
  expect(names(90, 5, 2)).toEqual([4, 5]);
});

it('T-TPL-C290-3 中英文预设均能重读，双行窗口只取五条', () => {
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets[0]).toMatchObject({ count: 14, visibleRows: 10, motionBlur: true });
    expect(presets[1]).toMatchObject({ count: 5, visibleRows: 2 });
    expect(presets[2]).toMatchObject({ count: 4, visibleRows: 3 });
    for (const preset of presets) expect(sanitizeParams(params, preset, { locale })).toEqual(preset);
  }
});

it('T-TPL-C290-4 逐条加入、七处音峰、末段下滑可重复取样', () => {
  const win = overlayWindows(30, 0.8, 2, 0.45);
  expect(SOUNDS).toEqual([10, 21, 30, 41, 52, 60, 80]);
  for (const [i, f] of ARRIVALS.entries()) {
    expect(names(f - 1)).not.toContain(i + 1);
    expect(names(f)).toContain(i + 1);
    const before = names(f + 1);
    names(142);
    expect(names(f + 1)).toEqual(before);
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
  expect(names(140)).toEqual([5, 6, 7, 8, 9, 10, 11]);
  expect(names(143)).toEqual([5, 6, 7, 8]);
});

it('T-TPL-C290-5 第十四条按右沿滑入，第 144 帧仍有两行和一条下沿，随后才透明', () => {
  const p = applyPreset(params, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(146);
  const last = (f: number) => logAt(refFrameAt(f / 60, win, SEG), Array<number>(14).fill(LINE), 10)[0]!;
  for (const [f, edge] of [[69, 220], [72, 239], [79, 285], [82, 299], [89, 314]] as const) {
    expect(last(f).x + 314).toBeCloseTo(edge);
  }
  expect(last(69).alpha).toBeGreaterThan(.9);
  expect(timeAtRef(144, win, SEG) * 60).toBeCloseTo(144);
  expect(names(144)).toEqual([5, 6, 7]);
  const edge = logAt(144, Array<number>(14).fill(LINE), 10).find(row => row.index === 6)!;
  expect(edge.bottom - edge.y).toBeCloseTo(.4);
});
