import { readFileSync } from 'node:fs';
import { decodePng } from '../../scripts/mascot-bake/png';

it('T-TPL-C287-5 三画幅停留时中心格和右上角均不露底', () => {
  for (const aspect of ['16x9', '9x16', '1x1']) {
    const png = new URL(`../fixtures/baselines/allay.builtin.dotmatrix-stats/${aspect}-cut.png`, import.meta.url);
    const { data, width, height } = decodePng(readFileSync(png));
    const alpha = (x: number, y: number) => data[4 * (Math.floor(y * height / 360) * width + Math.floor(x * width / 640)) + 3];
    for (let y = 180; y < 184; y++) {
      for (let x = 320; x < 324; x++) expect(alpha(x, y)).toBe(255);
    }
    expect(alpha(639, 0)).toBe(255);
  }
});
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, exposureRadius, staffPosition, bulletScale, heading, letterScale, noteDrift, noteOffset, pose, rankStrokes, stripeEdges } from '../../packages/templates/dotmatrix-stats/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/dotmatrix-stats/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C287-1 左下圆面覆盖右上角后反向开孔', () => {
  const coversCorner = (f: number) => {
    const { cx, cy } = pose(f);
    return Math.hypot(640 - 640 / 150 - cx, 360 / 150 - cy) < 800;
  };
  expect(pose(10).cx).toBeCloseTo(-474.6);
  expect(coversCorner(60)).toBe(false);
  for (const frame of [61, 105, 133]) {
    expect(coversCorner(frame)).toBe(true);
    expect(pose(frame).hole).toBe(0);
  }
  expect(pose(144).hole).toBeCloseTo(205.75);
  expect(pose(160).hole).toBeCloseTo(348.25);
});
it('T-TPL-C287-2 字母和说明顺序错开', () => {
  expect(letterScale(16, 0, 0, 4)).toBe(0);
  expect(letterScale(20, 0, 0, 4)).toBeCloseTo(.55);
  expect(letterScale(20, 0, 1, 4)).toBe(0);
  expect(letterScale(33, 0, 0, 4)).toBeGreaterThan(1);
  expect(pose(50).tagX).toBe(414);
  expect(letterScale(72, 2, 12, 13)).toBeGreaterThan(0);
  expect(letterScale(70, 2, 12, 13)).toBe(0);
  expect(letterScale(71, 2, 12, 13)).toBeLessThan(.2);
  expect(letterScale(83, 2, 12, 13)).toBeGreaterThanOrEqual(1);
  expect(letterScale(88, 3, 12, 13)).toBeGreaterThan(0);
  expect(letterScale(104, 4, 12, 13)).toBeGreaterThan(0);
  expect(letterScale(83, 4, 0, 13)).toBe(0);
  expect(pose(83, 4).bullet).toBeGreaterThan(0);
});
it('T-TPL-C287-3 双语预设可往返，默认 161 个帧间隔含补空终点', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(161);
    }
  }
});
it('T-TPL-C287-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C287-6 双行字保留内角和字腔，停留时道具不漂移', () => {
  const top = heading('ITEM')!;
  const bottom = heading('NAME')!;
  expect(top[0]!.bands.every(row => row.length === 2 && row[1] === 14.4)).toBe(true);
  expect(top[3]!.bands[3]).toHaveLength(6);
  expect(bottom[1]!.bands[1]).toEqual([0, 14.4, 19.2, 33.6]);
  expect(top[3]!.center + 24 + 332.6).toBeCloseTo(491);
  expect(bottom[3]!.center + 16.8 + 332.6).toBeCloseTo(515);
  expect(heading('物品')).toBeNull();
  expect(heading('')).toBeNull();
  expect([42, 76, 108, 132].map(f => [pose(f).x, pose(f).y])).toEqual(Array(4).fill([164, 191.25]));
  expect(pose(44).tag).toBeLessThan(.08);
  expect(pose(63).tag).toBe(1);
});

it('T-TPL-C287-7 三颗说明菱形的首帧、峰值和回落均按绿色积分校准', () => {
  for (const [i, [first, peak, area]] of ([[46, 53, 182], [61, 77, 225], [79, 93, 226]] as const).entries()) {
    const sample = (f: number) => (11 * bulletScale(f, i + 2)) ** 2;
    expect(sample(first - 1)).toBe(0);
    expect(sample(first)).toBeGreaterThan(0);
    expect(sample(peak)).toBeCloseTo(area);
    expect(sample(peak - 1)).toBeLessThan(sample(peak));
    expect(sample(peak + 1)).toBeLessThan(sample(peak));
    expect(sample(120)).toBeCloseTo(128);
  }
  expect((pose(63, 2).bullet * 11) ** 2).toBeCloseTo(119);
  expect((pose(83, 4).bullet * 11) ** 2).toBeCloseTo(67);
  expect((pose(96, 4).bullet * 11) ** 2).toBeCloseTo(174);
});

it('T-TPL-C287-8 金签上的 R 和 A 横笔错开，I 有上下横杠，Y 下端收拢', () => {
  const filled = (x: number, y: number) => rankStrokes.some(([left, top, w, h]) => {
    const u = x + .5 - pose(120).tagX, v = y + .5 - 50;
    return u >= left && u < left + w && v >= top && v < top + h;
  });
  expect([55, 57, 59, 61].map(y => filled(342, y))).toEqual([true, false, true, false]);
  expect([55, 57, 59, 61].map(y => filled(354, y))).toEqual([true, false, false, true]);
  expect([55, 59, 64].map(y => filled(375, y))).toEqual([true, false, true]);
  expect([55, 59, 64].map(y => filled(402, y))).toEqual([false, true, true]);
  expect(Math.min(...rankStrokes.map(([x]) => x)) + pose(120).tagX).toBeCloseTo(336, 0);
  expect(Math.max(...rankStrokes.map(([x, , w]) => x + w)) + pose(120).tagX).toBeCloseTo(408, 0);
});

it('T-TPL-C287-9 说明逐行相隔十六帧，首行横移收稳，空格后的字距单独补偿', () => {
  for (const row of [2, 3, 4]) {
    const at = 54 + (row - 2) * 16;
    const first = (f: number) => letterScale(at + f, row, 0, 13);
    expect(first(0)).toBe(0);
    expect(first(1)).toBeGreaterThan(0);
    expect(first(2)).toBeCloseTo(.42);
    expect(first(11)).toBeGreaterThan(first(10));
    expect(first(11)).toBeGreaterThan(first(12));
    expect(first(22)).toBe(1);
    expect(letterScale(at + 18, row, 12, 13)).toBeGreaterThan(.3);
  }
  expect(noteDrift(56, 2, .42)).toBeCloseTo(3.8, 1);
  expect(noteDrift(120, 2, 1)).toBe(0);
  expect(noteOffset(2, 0) + 364.33).toBeCloseTo(365, 1);
  expect(noteOffset(2, 10) + 472.67).toBeCloseTo(470, 0);
  expect(noteOffset(2, 12) + 492.67).toBeCloseTo(491, 0);
  expect(noteOffset(3, 0) - noteOffset(2, 0)).toBeCloseTo(.6);
});

it('T-TPL-C287-10 三条斜带逐格变宽，退场孔心随半径向右下移动', () => {
  expect(stripeEdges(0)).toEqual([0, 7, 33, 39]);
  expect(stripeEdges(37)).toEqual([8, 16, 38, 45]);
  expect(stripeEdges(74)).toEqual([19, 29, 45, 51]);
  for (let j = 1; j < 75; j++) {
    const prev = stripeEdges(j - 1);
    stripeEdges(j).forEach((x, i) => expect([0, 1]).toContain(x - prev[i]!));
  }
  for (const [f, x, y] of [[134, 315.9, 177.85], [140, 317.1, 179.15], [144, 318.35, 180.25], [160, 320.15, 181.9]] as const) {
    expect(Math.hypot(pose(f).holeX - x, pose(f).holeY - y)).toBeLessThan(.25);
  }
});

it('T-TPL-C287-11 第 133 帧中央四格打开、外围曝光部分透出，最后一帧保留四角，另加一个透明端点', () => {
  const holes = (frame: number) => {
    const p = pose(frame);
    const r = exposureRadius(frame, frame);
    let count = 0;
    for (let x = 0; x < 75; x++) for (let y = 0; y < 75; y++) {
      if (Math.hypot((x + .5) * 640 / 75 - p.holeX, (y + .5) * 360 / 75 - p.holeY) < r) count++;
    }
    return count;
  };
  expect(exposureRadius(132.24, 132)).toBe(0);
  expect(holes(133)).toBe(4);
  expect(exposureRadius(133.22, 133)).toBeGreaterThan(Math.hypot(640 / 150, 7.2));
  expect(holes(134)).toBeGreaterThan(6);
  expect(holes(160)).toBeLessThan(75 * 75);
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(p.item).toBe('minecraft:mace');
  expect(staffPosition(120)).toEqual(staffPosition(42));
  expect(staffPosition(20).x).toBeCloseTo(73.5);
  expect(Math.round(60 * (Number(p.inDuration) + Number(p.hold) + Number(p.outDuration))) + 1).toBe(162);
});
