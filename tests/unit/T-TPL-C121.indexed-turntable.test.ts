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
    expect(a).toMatchObject({ item: 'minecraft:diamond_sword', patina: true, display: 'auto', stepAngle: 55, motionBlur: true });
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
    const { radius, out, x: cx, y: cy } = wipeAt(f);
    let n = 0;
    for (let j = 0; j < 40; j++) {
      for (let i = 0; i < 40; i++) {
        const x = i * 24 + 12, y = j * 13.5 + 6.75;
        const distance = Math.hypot(x - cx, y - cy);
        if (out ? distance >= radius : distance < radius) n++;
      }
    }
    return n;
  };
  expect([0, 6, 7, 8].map(count)).toEqual([0, 0, 1, 2]);
  expect([55, 60, 62, 66, 67, 68, 205, 206, 209].map(count)).toEqual([1585, 1594, 1596, 1599, 1599, 1600, 1600, 1599, 1599]);
  // f206 先露出第 20 行第 20 列，之后保持四帧才扩大。按 16 × 9 的格子统计参考原片。
  const first = wipeAt(206);
  expect(first.out).toBe(true);
  expect(Math.hypot(468 - first.x, 263.25 - first.y)).toBeLessThan(first.radius);
  expect(Math.hypot(468 - first.x, 276.75 - first.y)).toBeGreaterThan(first.radius);
  expect(Array.from({ length: 61 }, (_, i) => count(i + 7))).toEqual([
    1, 2, 4, 8, 15, 25, 41, 64, 99, 146, 210, 291, 381, 481, 576, 667, 748, 821, 886, 951,
    1008, 1059, 1107, 1153, 1195, 1232, 1268, 1302, 1333, 1363, 1393, 1417, 1442, 1462,
    1476, 1494, 1508, 1519, 1529, 1540, 1547, 1553, 1560, 1566, 1571, 1576, 1578, 1582,
    1585, 1587, 1590, 1592, 1593, 1594, 1596, 1596, 1598, 1598, 1599, 1599, 1599,
  ]);
  expect(Array.from({ length: 34 }, (_, i) => count(i + 206))).toEqual([
    1599, 1599, 1599, 1599, 1597, 1590, 1583, 1563, 1526, 1470, 1363, 1227, 1065, 887,
    752, 648, 552, 474, 405, 343, 289, 241, 195, 156, 118, 80, 59, 42, 32, 18, 13, 8, 6, 2,
  ]);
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

it('T-TPL-C121-7 展品首次露出、最高点、薄边与翻背时的偏摆', () => {
  expect(poseAt(20).x).toBeLessThan(0);
  expect(poseAt(21).x).toBe(0);
  expect(poseAt(22).x).toBe(30);
  expect(poseAt(50).y / 1.5).toBe(199);
  expect(poseAt(140).y / 1.5).toBe(165);
  expect([40, 75, 110, 155, 190].map(f => Math.sign(poseAt(f).roll))).toEqual([1, 0, -1, 0, 1]);
  for (const f of [21, 50, 75, 110, 155, 206, 220]) {
    expect(poseAt(f - 1).yaw).toBeLessThan(poseAt(f).yaw);
    expect(poseAt(f + 1).yaw).toBeGreaterThan(poseAt(f).yaw);
  }
});
