import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { fractureAge, satelliteAt } from '../../packages/templates/geode-reading/src/crystal';
import { BREAKS, copyAt, crystalAt, frameOffset, readings, rowAt, SEG, shellAt, smooth, wipeAt } from '../../packages/templates/geode-reading/src/layout';
import { columnNotes, displayInk, notes, paragraphAt } from '../../packages/templates/geode-reading/src/lettering';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/geode-reading/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

it('T-TPL-C146-1 最小裂距在内核脉冲最大时仍有净空，只脉冲一次', () => {
  const min = sanitizeParams(params, { split: 8 });
  expect(min.split).toBe(8);
  expect(shellAt(33, 8)).toEqual({ phase: 0, offset: 0, radius: 0 });
  expect(shellAt(89, 8)).toEqual({ phase: 1, offset: 56, radius: 52 });
  const radii: number[] = [];
  for (let f = 89; f <= 411; f++) {
    const s = shellAt(f, 8);
    expect(s.offset - 288 * .046 * Math.sin(.045)).toBeGreaterThan(s.radius);
    radii.push(s.radius);
  }
  expect(Math.max(...radii)).toBe(55);
  expect(radii.filter(r => r === 55)).toHaveLength(1);
  expect(shellAt(432, 72).phase).toBe(0);
});

it('T-TPL-C146-2 标签不随开壳变形，最大裂距仍留 12 单位，数字右对齐且量尺相同', () => {
  const edge = 144 + shellAt(191, 72).offset;
  for (const wide of [false, true]) {
    const rows = [0, 50, 100].map((v, i) => rowAt(191, i, v, wide));
    expect(rows.map(r => r.length)).toEqual(wide ? [0, 144, 288] : [0, 242, 484]);
    for (const [i, row] of rows.entries()) {
      const margin = wide ? Math.min(Math.abs(row.x), Math.abs(row.right)) - edge : row.y - 42 - 144;
      expect(margin).toBeGreaterThanOrEqual(12);
      for (const f of [33, 65, 89, 101, 200, 400, 425]) {
        expect(rowAt(f, i, 42, wide)).toMatchObject({ x: row.x, y: row.y, right: row.right });
      }
    }
  }
});

it('T-TPL-C146-3 中文和英文标准预设保留双栏，开晶宽读只覆盖四个数值', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [normal, open] = manifest.presets!.map(p => applyPreset(params, p, { locale }));
    expect(normal).toMatchObject({ split: 32, seed: 33, value1: 40, value2: 40, value3: 40, motionBlur: true });
    expect(open).toEqual({ ...normal, split: 58, value1: 20, value2: 55, value3: 90 });
    const labels = [1, 2, 3].map(i => String(normal![`label${i}`]));
    expect(readings('auto', 32, labels, [40, 40, 40])).toBe(false);
    expect(readings('auto', 58, labels, [20, 55, 90])).toBe(true);
    expect(readings('auto', 32, [''], [40])).toBe(true);
    expect(readings('lore', 58, labels, [20])).toBe(false);
    expect(readings('metrics', 32, labels, [40])).toBe(true);
  }
  expect(sanitizeParams(params, { sound: null, motionBlur: false })).toMatchObject({ sound: null, motionBlur: false });
});

it('T-TPL-C146-4 逐事件前后可乱序回取，保留 f435 并追加透明终点', () => {
  expect(win.duration * 60).toBeCloseTo(436);
  expect(refFrameAt(435 / 60, win, SEG)).toBeCloseTo(435);
  expect(wipeAt(435).radius).toBe(16);
  expect(wipeAt(436).radius).toBe(0);
  const frames = [1, ...BREAKS, 33, 89, 101, 105, 128, 151, 165, 177, 210, 258, 315, 411, 420, 432, 435].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => [wipeAt(f), shellAt(f, 58), crystalAt(f), copyAt(f), ...BREAKS.map((v, i) => satelliteAt(f, i, v)), paragraphAt(f, 206, 5, 8)];
  const actual = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(actual);
  const custom = overlayWindows(30, .54, 2.8, .4);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, custom, SEG), custom, SEG)).toBeCloseTo(f, 8);
});

it('T-TPL-C146-6 展示粗体的阶梯接头和两侧字腔分明，宽字不侵占字距', () => {
  for (const ch of ['M', 'W']) {
    const row = ch === 'M' ? 8 : 5;
    const bits = Array.from({ length: 22 }, (_, x) => Number(displayInk(ch, x, row))).join('');
    expect(bits).toBe('1111000011110000111100');
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 20; x++) expect(displayInk('M', x, y)).toBe(displayInk('W', x, 13 - y));
    }
  }
  expect(displayInk('A', 6, 4)).toBe(false);
  expect(displayInk('A', 6, 7)).toBe(true);
});

it('T-TPL-C146-7 扫光峰值不被菱形缝挡住，绿晶在青晶碎裂时已升起', () => {
  expect(wipeAt(12).aperture).toBeGreaterThanOrEqual(92);
  expect(wipeAt(5).aperture).toBe(50);
  const green = satelliteAt(58, 6, BREAKS[6]);
  expect(green.size).toBeGreaterThan(300);
  expect(green.y).toBeLessThan(210);
  expect(green.x).toBeGreaterThan(640);
});

it('T-TPL-C146-8 框体相对标题独立漂移，退出时不带动标题，乱序回取一致', () => {
  const frames = [163, 210, 315, 400, 411, 416, 420, 422];
  const offsets = [0, 8, 0, -12, -14, -14, -15, -16];
  expect(frames.map(frameOffset)).toEqual(offsets);
  expect(frameOffset(421)).toBe(-15.5);
  expect(copyAt(422).y).toBe(158);
  expect([...frames].reverse().map(frameOffset).reverse()).toEqual(offsets);
  for (const [f, y] of [[210, 87], [315, 81], [400, 82], [422, 51]] as const) {
    const p = copyAt(f);
    // 沿原片 x=650 的竖线求与旋转后上框的交点。
    const edge = p.y + (frameOffset(f) - 78) * p.scale / Math.cos(p.tilt) - (650 - p.x) * Math.tan(p.tilt);
    expect(Math.abs(edge - y)).toBeLessThan(3);
  }
});

it('T-TPL-C146-5 两栏保留段间空行和组合字，写完左栏才开始右栏', () => {
  expect(notes('Fée\n\n晶相', 2, 6)).toEqual(['Fé', 'e', '', '晶相']);
  expect(notes('A\nB\nC', 20, 2)).toEqual(['A', 'B C']);
  const long = notes('晶\n'.repeat(12) + '界'.repeat(336), 35, 11);
  expect(long).toHaveLength(11);
  expect(Math.max(...long.map(s => s.length))).toBeLessThanOrEqual(33);
  expect(long.join('').replaceAll(' ', '')).toBe('晶'.repeat(12) + '界'.repeat(336));
  expect(paragraphAt(257, 206, 7, 8)).toBe(1);
  expect(paragraphAt(257, 258, 0, 8)).toBe(0);
  expect(paragraphAt(310, 258, 7, 8)).toBe(1);
  expect(copyAt(315)).toMatchObject({ x: 467, y: 159, scale: 1, border: 1, panel: 1 });
});

it('T-TPL-C146-10 双栏各八行，保留原有段落和最长行，改名后符文与标题一致', () => {
  for (const locale of ['en', 'zh-CN']) {
    const p = applyPreset(params, manifest.presets![0]!, { locale });
    const left = columnNotes(String(p.leftText), false), right = columnNotes(String(p.rightText), true);
    expect(left).toHaveLength(8);
    expect(right).toHaveLength(8);
    expect(left[3]).toBe('');
    expect([right[2], right[5]]).toEqual(['', '']);
    expect(left.join('\n')).toBe(p.leftText);
    expect(right.join('\n')).toBe(p.rightText);
    if (locale === 'en') {
      expect(p.title).toBe('ASTER GEM');
      expect(p.runes).toBe(p.title);
      expect(left.map(s => s.length)).toEqual([33, 36, 16, 0, 34, 30, 45, 16]);
      expect(right.map(s => s.length)).toEqual([30, 16, 0, 33, 26, 0, 35, 37]);
    }
  }
});

it('T-TPL-C146-11 主晶体顶面两处高光随横移和悬浮对齐，不把背面厚度计入正面宽度', () => {
  for (const [f, x, y, w] of [[58, 611, 228, 166], [97, 344, 254, 156], [210, 224, 290, 155],
    [315, 216, 238, 152], [350, 216, 226, 153], [400, 218, 250, 151]] as const) {
    const p = crystalAt(f), span = p.size * 7 / 16;
    expect(Math.abs(p.x - span * Math.sin(p.tilt) - x), `f${f} x`).toBeLessThanOrEqual(2);
    expect(Math.abs(p.y - span * Math.cos(p.tilt) - y), `f${f} y`).toBeLessThanOrEqual(2);
    expect(Math.abs(span - w), `f${f} w`).toBeLessThanOrEqual(2);
  }
});

it('T-TPL-C146-9 青晶先裂开再飞散，绿晶到第 97 帧已过半程，倒播回到相同阶段', () => {
  const samples = (f: number) => fractureAge(f, 4, BREAKS[4]);
  expect(samples(56)).toBeLessThan(0);
  expect(samples(58)).toBeCloseTo(1.35);
  expect(samples(60)).toBeCloseTo(3.35);
  expect(fractureAge(97, 6, BREAKS[6])).toBe(12);
  expect(samples(58)).toBeCloseTo(1.35);
});

it('T-TPL-C146-13 橙晶和绿晶跟随连通面断裂，后段绿晶碎片沿左上方移动', () => {
  expect(BREAKS).toEqual([7, 24, 38, 53, 60, 66, 77]);
  const age = (f: number, i: 5 | 6) => fractureAge(f, i, BREAKS[i]);
  expect([63, 66, 68].map(f => age(f, 5))).toEqual([-1, 2, 5]);
  expect(age(75, 6)).toBeLessThan(0);
  expect(age(77, 6)).toBeCloseTo(1.9);
  expect(age(80, 6)).toBeCloseTo(6.7);
  expect(age(97, 6)).toBe(12);
  expect([77, 90, 97, 77].map(f => satelliteAt(f, 6, BREAKS[6]).x)).toEqual([605, 530, 491, 605]);
  for (const hit of BREAKS) expect(timeAtRef(hit, win, SEG) * 60).toBeCloseTo(hit, 8);
});

it('T-TPL-C146-14 R4 实拍校准：主标题在 f58 开始、f77 已完成显露', () => {
  expect(smooth(57, 58, 77)).toBe(0);
  expect(smooth(58, 58, 77)).toBe(0);
  expect(smooth(77, 58, 77)).toBe(1);
  expect(smooth(78, 58, 77)).toBe(1);
});
