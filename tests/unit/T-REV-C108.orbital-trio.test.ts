import { expect, it } from 'vitest';
import { subframeTimes } from '../../packages/engine/src/frames';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { cratePose, projectedScale, SEG, windows } from '../../packages/templates/orbital-trio/src/layout';

const win = windows(60, {});
const samples = (slot: number, frame: number) =>
  subframeTimes(frame / 60, 4, 180, 60, win.duration).map(t => cratePose(slot, refFrameAt(t, win, SEG), 78));

it('T-REV-C108-1 三个微小起点在第一拍后半段进入曝光，收回后无残影', () => {
  for (const [slot, first, x, last] of [[0, 10, 320.2, 229], [1, 52, 434.4, 224], [2, 99, 484.4, 219]] as const) {
    expect(samples(slot, first - 1).every(p => p.scale === 0)).toBe(true);
    const start = samples(slot, first);
    expect(start.map(p => p.scale > 0)).toEqual([false, false, true, true]);
    expect(Math.abs(start[2]!.x - x)).toBeLessThan(0.5);
    expect(start[3]!.scale).toBeGreaterThan(start[2]!.scale);
    expect(samples(slot, first + 1).every(p => p.scale > start[3]!.scale)).toBe(true);
    expect(samples(slot, last).every(p => p.scale > 0)).toBe(true);
    expect(samples(slot, last + 1).every(p => p.scale === 0)).toBe(true);
    expect(samples(slot, first)).toEqual(start);
  }
});

it('T-REV-C108-2 包角外沿按读帧及过冲峰宽高校正，普通方块不变形', () => {
  // R1 亮度差阈值 90 下的外框，按同帧原片外沿核对校正系数。
  for (const [slot, frame, w, h, targetW, targetH] of [
    [0, 150, 82, 79, 79, 79], [2, 150, 89, 87, 86, 85], [2, 110, 104, 102, 100, 100],
  ] as const) {
    const { scale } = cratePose(slot, frame, 78);
    const p = projectedScale(slot, scale, true);
    expect(Math.abs(Math.round(w * p.x / scale) - targetW)).toBeLessThanOrEqual(1);
    expect(Math.abs(Math.round(h * p.y / scale) - targetH)).toBeLessThanOrEqual(1);
    expect(projectedScale(slot, scale, false)).toEqual({ x: scale, y: scale });
  }
  expect(projectedScale(1, 1, true)).toEqual({ x: 1, y: 1 });
});
