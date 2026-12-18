import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 70, outStart: 550, outEnd: 621 };
export function hangingAt(f: number, rope: number, swing: number) {
  const bottom = lerpKeys([
    [8, -22], [12, 2], [16, 16], [20, 35], [22, 49], [25, 74], [27, 89], [30, 102],
    [31, 105], [33, 117], [35, 122], [36, 122], [38, 116], [41, 103], [44, 94], [46, 94],
    [50, 101], [55, 106], [60, 104], [80, 102], [120, 103], [160, 101], [200, 104],
    [300, 103], [380, 107], [450, 104], [540, 103], [580, 105], [600, 105], [604, 102],
    [608, 94], [610, 88], [612, 80], [615, 62], [617, 44], [618, 31], [619, 14], [620, -8], [621, -36],
  ], f);
  const scale = lerpKeys([[12, 409], [20, 398], [25, 378], [30, 362], [35, 351], [40, 358], [45, 365], [50, 361], [60, 360]], f) / 360;
  const age = Math.max(0, f - 27);
  const tilt = swing * Math.PI / 180 * Math.sin(age * 0.17) * Math.exp(-age / 46);
  const length = rope / 2;
  const lift = bottom - 77 * scale - 28;
  const drift = lerpKeys([[25, -1], [35, 0], [45, 2], [60, -2], [70, 0], [120, 1], [160, -1], [300, 1], [380, -1], [540, 1], [610, -1]], f);
  const along = Math.max(0, Math.min(1, (bottom - 12) / 80));
  return { scale, x: drift + length * Math.sin(tilt), top: lift + 28 + along * (length * Math.cos(tilt) - 28) };
}

export function suspension(pose: ReturnType<typeof hangingAt>, width: number, side: number) {
  const anchor = side * width * 0.315;
  const dx = pose.x + anchor * (pose.scale - 1);
  const dy = pose.top + 2;
  return { dx, dy, x: anchor + dx / 2, y: -dy / 2 };
}
