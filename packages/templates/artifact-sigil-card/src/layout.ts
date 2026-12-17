// C280 遗物印记牌，参考片 550 的帧号，从零开始。坐标以 640 × 360 左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';
export const SEG = {
  inStart: 1,
  inEnd: 63,
  outStart: 160,
  outEnd: 179
};
export const CUES = [5, 173] as const;
export function pose(f: number) {
  return {
    radius: lerpKeys([[0, -235], [5, 99], [10, 253], [12, 319], [20, 482], [33, 695]], f),
    y: lerpKeys([[1, -140], [12, -21], [20, 32], [35, 98], [44, 120], [65, 143], [105, 147], [158, 147]], f),
    tilt: lerpKeys([[1, 1.48], [12, 1.13], [26, .5], [44, -.09], [89, .15], [160, .12]], f),
    rise: lerpKeys([[15, 25], [34, 11], [53, 3], [72, 0]], f),
    name: lerpKeys([[7, 0], [12, .38], [27, 1]], f),
    zoom: lerpKeys([[160, 1], [170, 1.07], [175, 1.21], [177, 1.46]], f),
    fade: lerpKeys([[175, 1], [176, .83], [177, .24], [178, 0]], f)
  };
}
