import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 65, outStart: 300, outEnd: 330 };
export const CHANGE = 124;
export const deltaText = (value: number) => (value > 0 ? '+' : '') + String(value);
export function poseAt(f: number, center = f) {
  const width = lerpKeys([[1, 0], [5, 82], [10, 186], [15, 248], [20, 290], [25, 322], [30, 346], [35, 364], [40, 376], [45, 386], [54, 396], [65, 400]], f);
  const scale = lerpKeys([[300, 1], [306, 0.97], [312, 0.89], [318, 0.74], [321, 0.61], [324, 0.41], [327, 0.03], [328, 0]], f);
  // 由 x240、490 两条竖线的框顶高度分解平移和转角。
  const angle = lerpKeys([[118, 0], [120, .004], [122, .012], [123, .02], [124, .028], [125, .036], [126, .032], [130, .02], [135, .012], [145, .004], [150, 0], [300, 0], [323, -.024]], f);
  const lift = lerpKeys([[118, 0], [120, .65], [122, 2.05], [123, 3.76], [124, 6.46], [125, 7.17], [126, 6.82], [130, 3.76], [135, 2.05], [145, .65], [150, 0]], f);
  const item = lerpKeys([[5, 0], [15, 0.48], [45, 1], [100, 1.11], [123, 0.91], [124, 0.83], [160, 1], [256, 1.03], [300, 1]], f);
  return { width, scale, angle, item, lift, upgraded: center >= CHANGE - 1e-8 };
}

export function lineAt(f: number, row: number, width: number) {
  const front = row === 0
    ? lerpKeys([[10, -24], [12, 22], [14, 62], [16, 102], [18, 117], [20, 150], [22, 151], [24, 161], [26, 183], [32, 296]], f)
    : (f - [0, 14, 17, 22][row]!) * 24;
  return { front, clip: Math.max(0, width - 126), shift: Math.max(0, 4 - (f - 12) * 1.3) };
}
