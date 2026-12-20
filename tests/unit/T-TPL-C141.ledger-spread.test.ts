import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bookAt, exhibitAt, exhibitLayout, fanAt, fanEdgeAt, impressionAt, letterAt, metricsMode, pageCenter, projection, rowAt, SEG, SHEETS, TITLES } from '../../packages/templates/ledger-spread/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/ledger-spread/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

it('T-TPL-C141-1 三行依次出现，三位数和个位数共用右缘和量尺，读帧静止', () => {
  const rows = (f: number) => [0, 50, 100].map((v, i) => rowAt(f, i, v));
  expect([125, 131, 154, 177].map(f => rows(f).filter(r => r.amount >= .5).length)).toEqual([0, 1, 2, 3]);
  expect(rows(183).map(r => r.length)).toEqual([0, 108, 216]);
  expect(rows(183).map(r => r.units)).toEqual([268, 268, 268]);
  for (const f of [190, 282, 370, 462, 600, 618]) expect(bookAt(f, true)).toEqual(bookAt(183, true));
});

it('T-TPL-C141-2 横屏左右对页，窄屏上下对页，身份和属性的顺序不互换', () => {
  expect([-1, 1].map(s => pageCenter(false, s))).toEqual([{ x: -160, y: 0 }, { x: 160, y: 0 }]);
  expect([-1, 1].map(s => pageCenter(true, s))).toEqual([{ x: 0, y: 197 }, { x: 0, y: -197 }]);
  for (const vertical of [true, false]) {
    const p = projection(.25, vertical);
    expect(p.extent / (1 + p.perspective * (vertical ? 394 : 320))).toBeCloseTo(Math.SQRT1_2);
    const reverse = projection(-.25, vertical);
    expect(reverse.depth).toBeCloseTo(-p.depth);
    expect(reverse.extent / (1 - reverse.perspective * (vertical ? 394 : 320))).toBeCloseTo(Math.SQRT1_2);
    expect(reverse.extent).toBeCloseTo(p.extent);
  }
});

it('T-TPL-C141-3 双语标准演示保留三组图文，高低对照只改 0、50、100，空名称仍进属性版', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(v => applyPreset(params, v, { locale }));
    expect(a).toMatchObject({ item: 'minecraft:book', value1: 12, value2: 12, value3: 12, motionBlur: true });
    expect(b).toEqual({ ...a, value1: 0, value2: 50, value3: 100 });
    const labels = [1, 2, 3].map(i => String(a![`label${i}`]));
    const name = String(a!.name);
    expect(metricsMode('auto', name, labels, [12, 12, 12])).toBe(false);
    expect(metricsMode('auto', name, labels, [0, 50, 100])).toBe(true);
    expect(metricsMode('auto', '', labels, [12, 12, 12])).toBe(true);
    expect(metricsMode('entries', '', [], [100])).toBe(false);
    expect(metricsMode('metrics', name, labels, [12, 12, 12])).toBe(true);
  }
  expect(sanitizeParams(params, { sound: null, motionBlur: false })).toMatchObject({ sound: null, motionBlur: false });
});

it('T-TPL-C141-4 含终点 805 帧，合书、翻页与逐字的相邻帧和调时乱序可回取', () => {
  expect(win.duration * 60).toBeCloseTo(804);
  const frames = [1, 19, 73, 81, 97, 120, 125, 148, 171, 275, 282, 294, 455, 462, 472, 618, 642, 663, 690, 803].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => [bookAt(f, false), fanAt(f, 3), ...TITLES.map(start => [letterAt(f - start, 4, 9, true), impressionAt(f - start)])];
  const forward = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(forward);
  for (const f of frames) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
    const custom = overlayWindows(30, .43, 2.3, .82);
    expect(refFrameAt(timeAtRef(f, custom, SEG), custom, SEG)).toBeCloseTo(f, 8);
  }
});

it('T-TPL-C141-5 封面先过冲，扇页按序越脊，两次主翻页和合书各只过脊一次', () => {
  expect(bookAt(19, false).scale).toBeGreaterThan(bookAt(40, false).scale);
  const fan = Array.from({ length: SHEETS + 1 }, (_, i) => fanAt(90, i));
  expect(fan).toEqual([...fan].sort((a, b) => b - a));
  expect(fan[0]).toBeGreaterThan(.5);
  expect(fan[SHEETS]).toBeLessThan(.5);
  for (const f of [282, 462, 642]) {
    const phase = (t: number) => f === 642 ? bookAt(t, false).close : bookAt(t, false).phase;
    expect(phase(f - 1)).toBeLessThan(.5);
    expect(phase(f)).toBe(.5);
    expect(phase(f + 1)).toBeGreaterThan(.5);
  }
  // 原片 x=490 处的中线在 f690 还剩 8 个设计像素，封底有约 0.008 弧度倾斜。
  const last = bookAt(690, false);
  const top = last.y - last.scale * 197 / Math.cos(last.tilt) - (490 - last.x) * Math.tan(last.tilt);
  expect(Math.abs(top - 532)).toBeLessThan(1);
});

it('T-TPL-C141-7 两次抬页与合书前右缘先向外探，属性读帧和窄画幅不受影响', () => {
  for (const [f, right] of [[270, 819], [272, 819], [273, 815], [451, 815], [453, 811], [630, 841], [635, 823], [636, 801], [638, 733]] as const) {
    const book = bookAt(f, false);
    const phase = f >= 618 ? book.close : book.phase;
    const p = projection(phase, false, book.lift);
    const edge = book.x + 320 * p.extent / (1 + 320 * p.perspective);
    expect(Math.abs(edge - right)).toBeLessThan(4);
    expect(projection(phase, true, book.lift)).toEqual(projection(phase, true));
    if (f < 618) expect(bookAt(f, true).lift).toBe(0);
  }
  for (const f of [282, 462, 642, 650]) expect(bookAt(f, false).lift).toBe(0);
});

it('T-TPL-C141-6 扇页落稳后外缘复平，标题分两拍从聚拢到展开再收稳', () => {
  for (const [f, expected] of [[90, 15], [100, 16], [120, 13], [138, 0]] as const) {
    const edge = fanEdgeAt(f, true);
    expect(edge.drop + 197 * (edge.height - 1)).toBeCloseTo(expected);
  }
  const subtitle = (f: number, i: number) => letterAt(f - 275, i, 4, true, true);
  expect(subtitle(280, 0).alpha).toBe(0);
  expect(subtitle(285, 0).scale).toBeGreaterThan(.8);
  expect(subtitle(285, 1).spread).toBeLessThan(.35);
  expect(subtitle(285, 3).alpha).toBe(0);
  expect(subtitle(295, 3).spread).toBeGreaterThan(1);
  expect(subtitle(305, 3)).toEqual({ alpha: 1, offset: 0, spread: 1, scale: 1 });
  expect(letterAt(17, 0, 1, false).alpha).toBe(0);
  expect(letterAt(125, 31, 32, false).alpha).toBe(1);
});

it('T-TPL-C141-8 三次越脊后展品分别在 101、287、463 帧露出，缩放不依赖播放顺序', () => {
  const starts = [101, 287, 463];
  const ids = ['minecraft:diamond_pickaxe', 'minecraft:mace', 'minecraft:mace'];
  for (const locale of ['zh-CN', 'en']) {
    const standard = applyPreset(params, manifest.presets![0]!, { locale });
    expect([standard.item1, standard.item2, standard.item3]).toEqual(ids);
    expect(standard.item).toBe('minecraft:book');
  }
  for (const [i, f] of starts.entries()) {
    const first = exhibitAt(f, i);
    expect(exhibitAt(f - 1, i)).toEqual({ size: 0, stain: 0 });
    expect(first.size).toBeGreaterThan(0);
    expect(exhibitAt(f + 1, i).size).toBeGreaterThan(first.size);
    expect(exhibitAt(f + 80, i)).toEqual({ size: 1, stain: 1 });
    expect(exhibitAt(f, i)).toEqual(first);
  }
  const middle = exhibitLayout(1, ids[1]!);
  const last = exhibitLayout(2, ids[2]!);
  expect(middle.angle).toBeCloseTo(.705);
  expect(last.width).toBeGreaterThan(middle.width);
  expect(last.height).toBeLessThan(middle.height);
  expect(exhibitLayout(2, 'minecraft:apple')).toMatchObject({ angle: 0, tint: null, width: 186, height: 186 });
});
