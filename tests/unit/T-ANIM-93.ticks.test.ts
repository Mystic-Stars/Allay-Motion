import { describe, expect, it } from 'vitest';
import { tickFrames, tickText } from '../../apps/desktop/src/shared/animation/ticks';

// T-ANIM-93 时间轴刻度（shared/animation/ticks.ts）
describe('T-ANIM-93 时间轴刻度', () => {
  it('间隔总是整数帧，相邻两个至少隔 56 像素，能细到一帧', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (const span of [0.1, 0.4, 1, 2, 4, 15, 60, 300]) {
        const n = tickFrames(span, 600, fps);
        expect(Number.isInteger(n)).toBe(true);
        if (n < 60 * fps) expect((n / fps / span) * 600).toBeGreaterThanOrEqual(56);
      }
      expect(tickFrames(0.1, 600, fps)).toBe(1);
    }
  });

  it('同一把尺只用一种写法：整秒的写秒，细到帧的全写“秒:帧”', () => {
    const ruler = (span: number, fps: number) => {
      const step = tickFrames(span, 600, fps);
      return Array.from({ length: Math.floor((span * fps) / step) + 1 }, (_, i) => tickText(i * step, step, fps));
    };
    expect(ruler(2, 60)).toEqual(['0:00', '0:15', '0:30', '0:45', '1:00', '1:15', '1:30', '1:45', '2:00']);
    expect(ruler(5, 30)).toEqual(['0:00', '0:15', '1:00', '1:15', '2:00', '2:15', '3:00', '3:15', '4:00', '4:15', '5:00']);
    expect(ruler(10, 60)).toEqual(Array.from({ length: 11 }, (_, i) => `${i}s`));
    for (const fps of [24, 25, 30, 50, 60]) for (const span of [0.3, 1, 3, 8, 40]) expect(new Set(ruler(span, fps).map((x) => x.includes(':'))).size).toBe(1);
  });
});
