import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 40, outStart: 182, outEnd: 208 };
export const REPLY = 155;
export function answerAt(f: number, reply: string) {
  if (f < REPLY - 1e-6) return 'pending';
  return reply === 'accept' || reply === 'decline' ? reply : 'pending';
}
export function slipAt(f: number) {
  return {
    x: lerpKeys([[0, -4], [8, -3], [183, -3], [200, -2]], f),
    bottom: lerpKeys([
      [0, 8], [2, 29], [4, 44], [6, 54], [8, 61], [10, 67], [12, 72], [14, 76], [16, 79], [18, 81],
      [20, 83], [25, 86], [30, 87], [182, 87], [188, 86], [190, 83], [192, 73], [194, 53], [196, 32],
      [198, 18], [200, 9], [202, 4], [203, 1], [204, -3],
    ], f),
    reveal: lerpKeys([[16, 0], [22, 0.3], [31, 0.75], [36, 1]], f),
  };
}
