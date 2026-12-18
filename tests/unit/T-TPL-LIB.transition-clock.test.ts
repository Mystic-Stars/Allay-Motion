import { expect, it } from 'vitest';
import { subframeTimes } from '../../packages/engine/src/frames';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { transitionClock } from '../../packages/templates/_lib/src/transition-clock';
import { CUT, SEG } from '../../packages/templates/skyburst-veil/src/layout';

function clockAt(fps: number, params = {}) {
  const stage = { width: 1920, height: 1080, aspect: 16 / 9, fps, pixelScale: 1 };
  return transitionClock({ stage, params } as SetupContext, SEG, CUT);
}

it('T-TPL-LIB-CLK-1 剪辑点取整后相邻三帧的每个快门样本都在满幕段，首尾仍不可见', () => {
  for (const [fps, cut] of [[24, 10], [30, 13], [60, 25]] as const) {
    const clock = clockAt(fps);
    expect(Math.round(clock.cutTime * fps)).toBe(cut);
    for (const angle of [0, 180, 360]) {
      const sample = (t: number) => subframeTimes(t, 8, angle, fps, clock.duration).map(clock.sample);
      for (const i of [cut - 1, cut, cut + 1]) {
        expect(sample(i / fps).every(s => s.full && s.visible)).toBe(true);
      }
      for (const t of [0, clock.duration]) {
        expect(sample(t).every(s => !s.visible && !s.full)).toBe(true);
      }
    }
  }
});

it('T-TPL-LIB-CLK-2 长停留完整保留，默认 60 fps 不延长满幕段', () => {
  const normal = clockAt(60);
  for (let i = 0; i <= SEG.outEnd * 8; i++) {
    const s = normal.sample(i / 480);
    expect(s.full).toBe(i >= 23 * 8 && i <= 27 * 8);
  }
  const slow = clockAt(24, { inDuration: .5, hold: 2, outDuration: .5 });
  expect(slow.sample(.5).full).toBe(true);
  expect(slow.sample(2.5).full).toBe(true);
  expect(slow.sample(.49).full).toBe(false);
  expect(slow.sample(2.51).full).toBe(false);
});
