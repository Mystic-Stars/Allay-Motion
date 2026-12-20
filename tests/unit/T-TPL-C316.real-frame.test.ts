import { expect, it } from 'vitest';
import { capitalSpacing, exitStretch, rowAt } from '../../packages/templates/objective-prefix/src/layout';

it('T-TPL-C316-6 两行按各自墨宽和词距排版，收束前的右沿与参考位置一致', () => {
  for (const [second, line, expected, end] of [
    [false, 'NEW OBJECTIVE', [34, 52, 68, 95, 111, 128, 144, 160, 174, 190, 198, 214], 228],
    [true, 'TASK GOES HERE', [34, 47, 59, 72, 89, 102, 115, 128, 145, 158, 170, 183], 194],
  ] as const) {
    let x = 34, right = 34;
    const left = [];
    for (const ch of line) {
      const spacing = capitalSpacing(ch, second)!;
      if (spacing.ink) {
        left.push(x);
        right = x + spacing.ink;
      }
      x += spacing.advance;
    }
    expect(left).toHaveLength(expected.length);
    left.forEach((actual, i) => expect(Math.abs(actual - expected[i]!)).toBeLessThan(1));
    expect(Math.abs(right - end)).toBeLessThan(1);
  }
  expect(capitalSpacing('汉', false)).toBeNull();
  expect(capitalSpacing('a', true)).toBeNull();
});

it('T-TPL-C316-7 仅收束拍拉伸子帧，退出后一律为零', () => {
  for (const [second, f, last] of [[true, 320, 324], [false, 325, 329]] as const) {
    const at = (frame: number, dt: number) => {
      const r = rowAt(frame, second);
      return exitStretch(r.scaleX, r.blur, dt);
    };
    expect(at(67, -0.25)).toBe(at(67, 0.25));
    expect(at(f, -0.25)).toBeGreaterThan(at(f, 0));
    expect(at(f, 0)).toBeGreaterThan(at(f, 0.25));
    expect(at(last, -0.25)).toBe(0);
    expect(at(last, 0.25)).toBe(0);
  }
});
