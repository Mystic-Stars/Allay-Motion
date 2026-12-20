import { expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations } from '../../packages/templates/_lib/src/ref-track';
import { cellExposure, GRADES, SEG, TOTEM_SIZE } from '../../packages/templates/specimen-loupe/src/layout';

const d = refDurations(SEG);
const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
const sample = (f: number, i: number) => cellExposure(f / 60, win, i, .085);

it('T-TPL-C183-6 先导曝光仅一帧，主弹跳和最后一格退场不延迟', () => {
  for (let i = 0; i < 28; i++) {
    const f = 2 + i * 5;
    expect(sample(f - 1, i)).toEqual({ scale: 0, opacity: 0 });
    const lead = sample(f, i);
    expect(lead.scale).toBeCloseTo(i === 22 ? 0 : .024, 8);
    if (i === 22) expect(lead.opacity).toBeCloseTo(0, 9);
    if (i !== 22) expect(lead.opacity).toBeGreaterThan(0);
    expect(lead.opacity).toBeLessThan(1);
    expect(sample(f + 1, i).scale).toBeCloseTo(.055, 8);
    expect(sample(f + 11, i).scale).toBeCloseTo(1.085, 8);
    expect(sample(240, i)).toEqual({ scale: 1, opacity: 1 });
    expect(sample(345 + i, i).scale).toBeCloseTo(.073, 8);
    expect(sample(346 + i, i)).toEqual({ scale: 0, opacity: 0 });
    expect(sample(f, i)).toEqual(lead);
  }
  expect(sample(2, 0).opacity).toBeCloseTo(.19);
  expect(sample(42, 8).opacity).toBeCloseTo(.64);
  expect(sample(137, 27).opacity).toBeCloseTo(.43);
});

it('T-TPL-C183-7 图腾尺寸、色相与灰阶保留逐格标定', () => {
  expect(TOTEM_SIZE * 14 / 16).toBeCloseTo(69.2125, 4);
  expect(TOTEM_SIZE * 15 / 16).toBeCloseTo(74.15625, 4);
  expect(GRADES[7][0]).toBeCloseTo(-149.59, 2);
  expect(GRADES[10][2]).toBeCloseTo(-.057, 3);
  for (const [h, s, b, c] of GRADES) {
    expect(Math.abs(h)).toBeLessThanOrEqual(180);
    expect(Math.max(Math.abs(s), Math.abs(b), Math.abs(c))).toBeLessThanOrEqual(1);
  }
  for (const [, s] of GRADES.slice(21)) expect(s).toBeLessThan(-.98);
});
