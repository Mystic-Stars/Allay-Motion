import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, CELL, PLATE_HEIGHT, glint, glyphAt, layout, sample } from '../../packages/templates/painted-caption-strip/src/layout';
import { coverage, lettering } from '../../packages/templates/painted-caption-strip/src/ink';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/painted-caption-strip/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const timing = refDurations(SEG);
const win = overlayWindows(60, timing.inDuration, timing.hold, timing.outDuration);

describe('T-TPL-C162 渐染底签', () => {
  it('T-TPL-C162-1 双语默认值、预设与首尾端点', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(values).toMatchObject({ ...timing, line: 'Your Custom Text', font: { family: 'minecraft:default' } });
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
      }
    }
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(216);
    expect(refFrameAt(0, win, SEG)).toBeCloseTo(0);
    expect(refFrameAt(win.duration, win, SEG)).toBeCloseTo(215);
  });

  it('T-TPL-C162-2 底签宽度逐帧变化，字距在底签展开后继续增加', () => {
    const row = layout([5, 4, 4, 3.5, 2, 5.5, 4, 3.5, 2.5, 4, 7, 2, 5, 4, 5, 2.5]);
    expect(row.width).toBeCloseTo(275.48);
    expect(row.plate).toBeCloseTo(323.8);
    expect(PLATE_HEIGHT).toBeCloseTo(50.32);
    for (const [n, width] of [
      [6, 0], [7, .34], [12, 20.8], [24, 203.65], [36, 288.4], [54, 323.7],
      [108, 323.8], [190, 323.6], [200, 281.1], [206, 138], [208, 34.6], [210, 2.6], [211, 0],
    ] as const) {
      expect(Math.abs(sample(n).plate * row.plate - width)).toBeLessThan(.4);
    }
    for (const [n, left] of [[20, 292.7], [24, 263.3], [36, 218], [54, 189.3], [75, 182.7], [200, 200.7]] as const) {
      const first = glyphAt(n, 0, 16, row.centers[0]!, row.width);
      expect(Math.abs(320 + first.x - 2.5 * CELL * first.size - left)).toBeLessThan(1);
    }
    expect(glyphAt(18, 0, 16, 0, row.width).alpha).toBe(0);
    expect(glyphAt(24, 15, 16, 0, row.width).size).toBe(0);
    expect(glyphAt(34, 15, 16, 0, row.width).size).toBeGreaterThan(.65);
    expect(glyphAt(75, 0, 16, 0, row.width).baseline).toBe(10);
    expect(glyphAt(211, 0, 16, 0, row.width).size).toBe(0);
    const long = layout(Array<number>(40).fill(8));
    expect(long.plate * long.fit).toBeCloseTo(540);
    expect(layout([]).centers).toEqual([]);
  });

  it('T-TPL-C162-3 字内渐变和反向白光独立于底签，字影独立于墨迹', () => {
    expect(manifest.presets![1]!.params).toEqual({ fromColor: '#92AADD', toColor: '#91E4C6' });
    const values = defaultParams(defs, { locale: 'en' });
    const edited = sanitizeParams(defs, { ...values, back: '#AA1122' });
    expect(edited).toMatchObject({ fromColor: '#EF2CF5', toColor: '#87FCFD', back: '#AA1122' });
    expect(sample(29).start).toBeGreaterThan(1);
    expect(sample(45).middle).toBeGreaterThan(sample(70).middle);
    expect(glint(100, 1)).toBe(0);
    expect(glint(108, .95)).toBeGreaterThan(.95);
    expect(glint(108, .05)).toBe(0);
    expect(glint(112, .5)).toBe(1);
    expect(glint(116, .05)).toBe(1);
    expect(glint(116, .95)).toBe(0);
    expect(glint(123, 0)).toBe(0);
    const bitmap = { width: 8, height: 8, data: new Uint8Array(64) };
    expect(lettering(' ', bitmap, true).height).toBe(0);
    bitmap.data.fill(1, 8, 56);
    const glyph = lettering('o', bitmap, true);
    expect(glyph.width).toBe(4);
    expect(glyph.height).toBe(4.5);
    const image = coverage(glyph);
    const beforeInk = 4 * (image.w * 8 + 5);
    expect(image.rgba[beforeInk]).toBe(0);
    expect(image.rgba[beforeInk + 1]).toBeGreaterThan(0);
    expect(image.rgba[beforeInk + 4]).toBe(255);
  });

  it('T-TPL-C162-4 事件前后逐帧对齐，倒放可复现，变速保留首尾快门余量', () => {
    for (const event of [7, 20, 54, 75, 108, 116, 189, 210, ...CUES]) {
      for (const frame of [event - 1, event, event + 1]) {
        const f = refFrameAt(frame / 60, win, SEG);
        expect(f).toBeCloseTo(frame);
        const before = sample(f);
        sample(SEG.outEnd);
        expect(sample(f)).toEqual(before);
      }
    }
    for (const fps of [24, 60]) {
      const changed = overlayWindows(fps, .22, 1.3, .41);
      expect(refFrameAt(.5 / fps, changed, SEG)).toBeLessThan(SEG.inStart);
      expect(refFrameAt(changed.duration - .5 / fps, changed, SEG)).toBeGreaterThan(SEG.outEnd);
      for (const frame of CUES) {
        expect(refFrameAt(timeAtRef(frame, changed, SEG), changed, SEG)).toBeCloseTo(frame);
      }
    }
  });
});

it('T-TPL-C162-5 竖线从半像素处展开，静止读帧居中，退出时回到窄签', () => {
  const narrow = sample(9);
  expect(narrow.plateX).toBeCloseTo(.46);
  expect(narrow.plate * 323.8).toBeCloseTo(2.16);
  expect(sample(150).plateX).toBe(0);
  expect(sample(208).plateX).toBeCloseTo(.37);
  expect(sample(211).plate).toBe(0);
  expect(glyphAt(24, 5, 16, 0, 275.48).size).toBeGreaterThan(.4);
});
it('T-TPL-C162-6 宽小写的两处字腔保持透明，只有已有中竖延长到底', () => {
  const source = { width: 10, height: 10, data: new Uint8Array(100) };
  for (let y = 0; y < 10; y++) {
    source.data.fill(1, y * 10, y * 10 + 2);
    source.data.fill(1, y * 10 + 8, y * 10 + 10);
  }
  const blank = lettering('m', source, true);
  expect(blank.pixels.at(-8)).toBe(0);
  source.data.fill(1, 44, 46);
  source.data.fill(1, 54, 56);
  const glyph = lettering('m', source, true);
  expect([...glyph.pixels.slice(-14)]).toEqual([255,255,0,0,0,0,255,255,0,0,0,0,255,255]);
});
