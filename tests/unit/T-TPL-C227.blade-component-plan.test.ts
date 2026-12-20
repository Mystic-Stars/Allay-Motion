// C227 武器部件制法 allay.builtin.blade-component-plan 的验收测试（docs/templates/blade-component-plan.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片量的事件帧、两组预设和纯函数性质。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { tintDirection, toned } from '../../packages/templates/blade-component-plan/src/tone';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import {
  BOX_START, bowLift, boxAt, CUES, focusOffset, frameAt, irisAt, itemScaleAt, letterAt, LINK_Y, saturationAt, SEG, SLOT_START, slotPopAt, STAR_ROWS, STAR_START, STARS, starAt, starFill, SUBTITLE, TITLE, TABLE, tableAt,
} from '../../packages/templates/blade-component-plan/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/blade-component-plan/manifest.json', import.meta.url), 'utf8')));
const slotKeys = Array.from({ length: 9 }, (_, i) => `slot${i + 1}`);

it('T-TPL-C227-1 九格按 slot1–slot9 的顺序依次放入，每格的编号和时刻固定对应', () => {
  expect(manifest.params!.filter((p) => p.key.startsWith('slot')).map((p) => p.key)).toEqual(slotKeys);
  for (let i = 1; i < 9; i++) expect(SLOT_START[i]!).toBeGreaterThan(SLOT_START[i - 1]!);
  expect(SLOT_START[0]).toBe(343);
  expect(SLOT_START[8]).toBeCloseTo(377.4, 6);
  // 合成台先弹出（326–340），九格都在台子到位之后才放
  expect(tableAt(SLOT_START[0]!).scale).toBe(1);
  for (const s of SLOT_START) {
    expect(slotPopAt(s - 1, s - 1, s)).toBe(0);
    expect(slotPopAt(s, s, s)).toBeCloseTo(0.1, 6);
    expect(slotPopAt(s + 6, s + 6, s)).toBeCloseTo(1.12, 6);
    expect(slotPopAt(s + 30, s + 30, s)).toBe(1);
  }
  // 换一组格子里的物品不改变放入顺序（顺序只由格子编号决定）
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(slotKeys.map((k) => alternate![k])).toEqual(slotKeys.map((k) => standard![k]));
  }
});

it('T-TPL-C227-2 最终只保留一个完整成品：展品停留时原大，收尾圆窗合拢后画面清空', () => {
  expect(manifest.params!.filter((p) => p.type === 'item' && !p.key.startsWith('slot')).map((p) => p.key)).toEqual(['result']);
  expect(itemScaleAt(200)).toBeCloseTo(itemScaleAt(420), 6);
  expect(irisAt(28)).toBe(0);
  expect(irisAt(200)).toBe(1110);
  expect(irisAt(SEG.outEnd - 1)).toBe(0);
  for (let f = 447; f < 468; f++) expect(irisAt(f + 1)).toBeLessThanOrEqual(irisAt(f));
  // 四个描述框在合成台出现前淡出，收尾时只剩展品和合成台
  for (let b = 0; b < 4; b++) expect(boxAt(330, b).fade).toBe(0);
  expect([0, 1, 2, 3, 4].map((i) => starFill(4.5, i))).toEqual([1, 1, 1, 1, 0.5]);
  expect([0, 1, 2, 3, 4].map((i) => starFill(9, i))).toEqual([1, 1, 1, 1, 1]);
  expect([0, 1, 2, 3, 4].map((i) => starFill(-1, i))).toEqual([0, 0, 0, 0, 0]);
});

it('T-TPL-C227-3 两组预设：标准演示是长弓，替用展品换成钻石镐，参数可存取，默认含首尾共 476 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.result).toBe('minecraft:bow');
    expect(alternate!.result).toBe('minecraft:diamond_pickaxe');
    expect(alternate!.title).toBe(standard!.title);
    for (const p of [standard!, alternate!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  for (const p of manifest.presets!) {
    expect(p.name).toMatchObject({ 'zh-CN': expect.stringMatching(/\S/), en: expect.stringMatching(/\S/) });
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(476);
  expect(Math.round(win.out.end * 60)).toBe(SEG.outEnd);
});

it('T-TPL-C227-4 事件前、当、后一帧可复现，乱序回取结果一样', () => {
  expect(CUES.stars).toEqual([73, 77, 83, 89, 99]);
  expect(CUES.boxes).toEqual([BOX_START[0]! + 10, BOX_START[1]! + 5, BOX_START[2]! + 6, BOX_START[3]! + 5]);
  for (const s of STAR_START) {
    expect(starAt(s - 1, STAR_START.indexOf(s))).toBe(0);
  }
  const events = [28, 44, 50, 55, 59, 63, ...STAR_START, ...BOX_START, 306, 326, 352, ...SLOT_START, SEG.outStart, 447, 468];
  const snap = (f: number) => JSON.stringify([
    irisAt(f), itemScaleAt(f), frameAt(f), letterAt(f, 3, 'sub'), letterAt(f, 3, 'title'), STAR_START.map((_, i) => starAt(f, i)),
    BOX_START.map((_, b) => boxAt(f, b)), tableAt(f), SLOT_START.map((s) => slotPopAt(f, f, s)),
  ]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
});

it('T-TPL-C227-12 亮星分开弹出，第三颗过冲时第四颗还没有出现，连线略高于框心', () => {
  expect(STAR_START).toEqual([73, 79, 85, 93, 103]);
  expect(STAR_ROWS).toEqual([...STAR_ROWS].reverse());
  const size = Math.max(...STAR_ROWS) * STARS.pixel;
  expect(size).toBe(39);
  expect([0, 1, 2, 3, 4].map(i => Math.round(starAt(90, i) * size))).toEqual([39, 39, 52, 0, 0]);
  expect(starAt(103 - .25, 4)).toBe(0);
  expect(starAt(114, 4)).toBe(1);
  expect((540 + LINK_Y) / 3).toBe(208);
});

it('T-TPL-C227-5 默认褪色按原曲线从第 405 帧到第 458 帧，强度和透明色可存取', () => {
  const defaults = sanitizeParams(manifest.params!, {});
  expect(defaults).toMatchObject({ fadeStrength: 1, fadeColor: '#808080FF' });
  expect(saturationAt(405)).toBe(1);
  expect(saturationAt(440)).toBeCloseTo(18 / 53);
  expect(saturationAt(458)).toBe(0);
  const off = { fadeStrength: 0, fadeColor: '#ED325400' };
  expect(sanitizeParams(manifest.params!, off)).toMatchObject(off);
  const source = { r: .17, g: .65, b: .89 };
  const gray = toned(source, tintDirection({ r: .5, g: .5, b: .5 }), 0);
  expect(gray.r).toBeCloseTo(gray.g, 10);
  expect(gray.b).toBeCloseTo(gray.g, 10);
});

it('T-TPL-C227-9 褪色起点的中心帧保持原色，标准快门只有后四个子帧参与褪色', () => {
  const d = sanitizeParams(manifest.params!, {});
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  const sample = (f: number) => saturationAt(refFrameAt(f / 60, win, SEG));
  const shutter = (f: number) => Array.from({ length: 8 }, (_, i) => sample(f + (i - 3.5) / 16));
  expect(shutter(404)).toEqual(Array(8).fill(1));
  expect(sample(405)).toBe(1);
  expect(shutter(405).slice(0, 4)).toEqual([1, 1, 1, 1]);
  shutter(405).slice(4).forEach((s, i) => expect(s).toBeCloseTo(1 - (2 * i + 1) / (32 * 53), 12));
  expect(shutter(406).every(s => s < 1)).toBe(true);
  expect(sample(440)).toBeCloseTo(18 / 53, 12);
  expect(sample(458)).toBe(0);
  expect(shutter(458).slice(0, 4).every(s => s > 0)).toBe(true);
  expect(shutter(458).slice(4)).toEqual([0, 0, 0, 0]);
});

it('T-TPL-C227-10 合成台回弹后向右收稳，九个凹槽共边，标签左沿与首格对齐', () => {
  for (const [f, left, top, pitch] of [[340, 104, 164, 39], [343, 104, 163, 40], [405, 112, 166, 37.5]] as const) {
    const { x, scale } = tableAt(f);
    const edge = 320 + (x - 1.5 * TABLE.pitch * scale) / 3;
    expect(Math.abs(edge - left)).toBeLessThan(1);
    expect(Math.abs(180 + (TABLE.y + (TABLE.gridY - 1.5 * TABLE.pitch) * scale) / 3 - top)).toBeLessThan(1);
    expect(TABLE.pitch * scale / 3).toBeCloseTo(pitch, 1);
    expect(TABLE.labelX).toBe(-1.5 * TABLE.pitch);
  }
});

it('T-TPL-C227-11 默认退场逐帧对应原片，圆窗收口和褪灰均不提前', () => {
  const d = sanitizeParams(manifest.params!, {});
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  for (const [frame, radius] of [[451, 801], [452, 705], [453, 543], [458, 150], [463, 30], [468, 0]] as const) {
    const f = refFrameAt(frame / 60, win, SEG);
    expect(f).toBeCloseTo(frame, 10);
    expect(irisAt(f)).toBeCloseTo(radius, 8);
  }
});

it('T-TPL-C227-13 退场前景在快门内对称扩散，关快门时仍在原位', () => {
  for (const f of [90, 405, 425, 440, 451, 458, 463]) {
    expect(focusOffset(f, 0)).toEqual({ x: 0, y: 0 });
    for (const count of [4, 8]) {
      const samples = Array.from({ length: count }, (_, i) => focusOffset(f, ((i + .5) / count - .5) / 2));
      for (const axis of ['x', 'y'] as const) {
        expect(samples.reduce((sum, p) => sum + p[axis], 0)).toBeCloseTo(0, 10);
        const extent = Math.max(...samples.map(p => Math.abs(p[axis])));
        if (f <= 425) expect(extent).toBe(0);
        if (f === 451) expect(extent).toBeGreaterThan(4);
        expect(extent).toBeLessThanOrEqual(9);
      }
    }
  }
});

it('T-TPL-C227-6 染色保留线性亮度，暗部和高光仍在色域内', () => {
  const y = (c: { r: number; g: number; b: number }) => .2126 * c.r + .7152 * c.g + .0722 * c.b;
  for (const source of [{ r: .98, g: .99, b: 1 }, { r: .03, g: .02, b: 0 }, { r: .2, g: .6, b: .1 }]) {
    for (const channel of ['r', 'g', 'b'] as const) {
      const direction = tintDirection({ r: 0, g: 0, b: 0, [channel]: 1 });
      expect(toned(source, direction, 1)).toEqual(source);
      for (const s of [0, .5]) {
        const result = toned(source, direction, s);
        expect(y(result)).toBeCloseTo(y(source), 10);
        for (const v of Object.values(result)) {
          expect(v).toBeGreaterThanOrEqual(-1e-12);
          expect(v).toBeLessThanOrEqual(1 + 1e-12);
        }
        if (!s) expect(result[channel]).toBeGreaterThan(y(source));
      }
    }
  }
});

it('T-TPL-C227-14 开窗与收口的四角、色调检查帧和空尾逐帧对齐', () => {
  const p = sanitizeParams(manifest.params!, {});
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let f = 1; f <= 474; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 10);
  for (const [f, radius] of [[60, 312.4], [66, 345.8], [70, 360], [441, 366.3], [447, 335], [450, 292.7]] as const) {
    expect(Math.abs(irisAt(f) / 3 - radius)).toBeLessThan(.1);
  }
  expect(irisAt(466)).toBeGreaterThan(0);
  for (let f = 467; f <= 475; f++) expect(irisAt(f)).toBe(0);
  for (const f of [99, 202, 306, 409]) expect(bowLift(f) / 3).toBeCloseTo(7.5, 1);
  for (const f of [151, 254, 358]) expect(bowLift(f) / 3).toBeCloseTo(-7.5, 1);
});

it('T-TPL-C227-15 小标题 f47 先于圆窗露出，字幕和题名分别占 128、178 像素', () => {
  expect(letterAt(46, 0, 'sub')).toBe(0);
  expect(letterAt(47, 0, 'sub')).toBeGreaterThan(0);
  expect(letterAt(56, 5, 'sub')).toBe(0);
  expect(letterAt(72, 7, 'sub')).toBe(1);
  expect([SUBTITLE.maxWidth / 3, TITLE.maxWidth / 3]).toEqual([128, 178]);
  expect(180 + SUBTITLE.y / 3).toBe(20);
  expect(180 + TITLE.y / 3).toBe(50.5);
});
