// C277 双行简测，参考片 22 的帧号，从零开始。坐标以 640 × 360 左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';
export const SEG = {
  inStart: 1,
  inEnd: 103,
  outStart: 246,
  outEnd: 295
};
export const CUES = [20, 36, 46, 56, 90, 279] as const;
export function pose(f: number, i = 0) {
  const start = [26, 54, 84][i] ?? 26;
  return {
    left: lerpKeys([[4, 670], [10, 412], [20, 118], [26, 5], [34, -140]], f),
    top: lerpKeys([[245, -96], [250, -64], [260, -18], [268, 43], [270, 57], [280, 172], [288, 308], [290, 347], [293, 370]], f),
    x: lerpKeys([[7, 585], [20, 516], [36, 455], [58, 467], [116, 471], [180, 466], [256, 470]], f),
    turn: lerpKeys([[7, 2.6], [20, 1.85], [36, .21], [58, .46], [120, .53], [200, .47]], f),
    position: lerpKeys([[30, 0], [42, .72], [60, 1]], f),
    name: lerpKeys([[22, 0], [33, .66], [42, 1]], f),
    tag: lerpKeys([[42, 0], [56, 1]], f),
    note: lerpKeys([[start, 0], [start + 13, 1]], f)
  };
}
