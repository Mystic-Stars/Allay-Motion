import { expect, it } from 'vitest';
import { subframeTimes } from '../../packages/engine/src/frames';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { SEG, tokenPose, windows } from '../../packages/templates/triple-pickup/src/layout';

const win = windows(60, {});
function exposure(index: number, frame: number, stagger = 5 / 60) {
  return subframeTimes(frame / 60, 4, 180, 60, win.duration).map(t =>
    tokenPose(index, refFrameAt(t, win, SEG), stagger, 42).diameter);
}

it('T-REV-C107-1 原片微小起点只占首次曝光后半段，前帧无轮廓', () => {
  for (const [index, frame] of [1, 6, 15].entries()) {
    expect(exposure(index, frame - 1)).toEqual([0, 0, 0, 0]);
    const [a, b, c, d] = exposure(index, frame);
    expect([a, b]).toEqual([0, 0]);
    expect(c).toBeGreaterThan(0);
    expect(d).toBeCloseTo(1.2, 3);
    expect(Math.min(...exposure(index, frame + 1))).toBeGreaterThan(3.5);
    expect(exposure(index, 1, 0)).toEqual(exposure(0, 1, 0));
  }
});

it('T-REV-C107-2 最后一拍退场后所有子帧为空，倒拖仍回到同一曝光', () => {
  const flashed = exposure(2, 15);
  expect(Math.max(...exposure(2, 207))).toBeGreaterThan(2);
  for (let f = 208; f <= 225; f++) {
    for (let j = 0; j < 3; j++) expect(exposure(j, f)).toEqual([0, 0, 0, 0]);
  }
  expect(exposure(2, 15)).toEqual(flashed);
});
