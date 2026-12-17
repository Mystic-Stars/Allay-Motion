import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { dialAt, headingAt, indexedMode, noteAt, NOTES, NOTE_CUES, poseAt, SEG, STOPS, tagAt, wipeAt } from '../../packages/templates/indexed-turntable/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/indexed-turntable/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

it('T-TPL-C121-1 三个止动点只读取对针切面，空切面也占一槽，停稳至少九帧', () => {
  const stats = ['朝阳', '', '背光'];
  for (const step of [25, 55, 78, 90]) {
    for (const [i, f] of STOPS.entries()) {
      for (let t = f; t <= f + 9; t++) {
        const { angle, slot } = dialAt(t, step);
        expect(angle).toBe(i * step);
        expect(slot).toBe(i);
        expect(stats[slot]).toBe(stats[i]);
      }
    }
  }
});

it('T-TPL-C121-2 所有合法分度角都在半角换字，拖回前一帧恢复上一槽', () => {
  for (let step = 25; step <= 90; step++) {
    for (const [i, f] of [67, 119].entries()) {
      const frame = refFrameAt(f / 60, win, SEG);
      expect(dialAt(frame, step).angle).toBeCloseTo((i + .5) * step, 8);
      expect([f + 1, frame, f - .001, f - 1, 180, frame].map(t => dialAt(t, step).slot))
        .toEqual([i + 1, i + 1, i, i, 2, i + 1]);
    }
  }
});

it('T-TPL-C121-3 双语宽分度预设只改为 78 度，允许固定模式、关模糊和静音', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(v => applyPreset(params, v, { locale }));
    expect(a).toMatchObject({ display: 'auto', stepAngle: 55, motionBlur: true });
    expect(b).toEqual({ ...a, stepAngle: 78 });
    const stats = [1, 2, 3].map(i => String(a![`stat${i}`]));
    expect(indexedMode('auto', 55, stats)).toBe(false);
    expect(indexedMode('auto', 78, stats)).toBe(true);
    expect(indexedMode('auto', 55, ['', ...stats.slice(1)])).toBe(true);
    expect(indexedMode('notes', 78, stats)).toBe(false);
    expect(indexedMode('indexed', 55, stats)).toBe(true);
    const edited = { ...b, motionBlur: false, sound: null, entrySound: null, stat2: '' };
    expect(sanitizeParams(params, edited, { locale })).toEqual(edited);
    expect([87, 138].map(f => dialAt(f, Number(b!.stepAngle)).angle)).toEqual([78, 156]);
  }
});

it('T-TPL-C121-4 含终点 260 帧，止动、标题、说明和圆孔在事件相邻帧可乱序复取', () => {
  expect(Math.round(win.duration * 60) + 1).toBe(260);
  const samples = [7, 22, 25, ...STOPS, 51, ...NOTE_CUES, ...NOTES, 67, 75, 119, 155, 210, 239, 240].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => [dialAt(f, 78), poseAt(f), wipeAt(f), tagAt(f), headingAt(f, 3, 4, false), ...NOTES.map(start => noteAt(f, start, 0, 13))];
  const first = samples.map(sample);
  expect([...samples].reverse().map(sample).reverse()).toEqual(first);
  for (const f of samples) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  for (const fps of [24, 30, 60]) {
    const custom = overlayWindows(fps, .55, 3.25, .46);
    for (const f of samples) expect(refFrameAt(timeAtRef(f, custom, SEG), custom, SEG)).toBeCloseTo(f, 8);
  }
});

it('T-TPL-C121-5 首格从左下揭开，中央先退，右下角保留到第 239 帧', () => {
  const count = (f: number) => {
    const { radius, out } = wipeAt(f);
    let n = 0;
    for (let j = 0; j < 40; j++) {
      for (let i = 0; i < 40; i++) {
        const x = i * 24 + 12, y = j * 13.5 + 6.75;
        if (out ? Math.hypot(x - 473, y - 268) >= radius : Math.hypot(x + 770, y - 1120) < radius) n++;
      }
    }
    return n;
  };
  expect([0, 6, 7, 8].map(count)).toEqual([0, 0, 1, 2]);
  expect([55, 60, 62, 66, 67, 68, 209].map(count)).toEqual([1585, 1594, 1596, 1599, 1599, 1600, 1600]);
  expect([210, 221, 222, 223, 235, 237, 239].map(count)).toEqual([1597, 648, 552, 474, 18, 8, 2]);
  expect([240, 259].map(count)).toEqual([0, 0]);
});

it('T-TPL-C121-6 两次薄边之间展示背面，标题和说明首尾字分别过冲', () => {
  expect([35, 75, 110, 155, 225].map(f => poseAt(f).yaw)).toEqual([0, 90, 180, 270, 360]);
  expect(headingAt(40, 0, 4, false).rise).toBe(-29);
  expect(headingAt(40, 3, 4, false).alpha).toBe(0);
  expect(headingAt(60, 3, 4, false).scale).toBeCloseTo(1.1);
  expect(headingAt(80, 0, 1, true)).toEqual({ rise: 0, scale: 1, alpha: 1 });
  expect(tagAt(60).left).toBe(695);
  expect(tagAt(142)).toEqual({ left: 592.5, alpha: 1 });
  for (const start of NOTES) {
    expect(noteAt(start + 3, start, 0, 13).alpha).toBe(1);
    expect(noteAt(start + 3, start, 12, 13).alpha).toBe(0);
    expect(noteAt(start + 26, start, 12, 13).scale).toBeGreaterThan(1);
    expect(noteAt(start + 34, start, 12, 13).scale).toBe(1);
  }
});
