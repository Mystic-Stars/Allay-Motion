// C159 首次发现签，参考片 145 的帧号，从零开始。坐标以 640 × 360 左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';
export const SEG = {
  inStart: 1,
  inEnd: 95,
  outStart: 285,
  outEnd: 327
};
export const CUES = [7, 48, 68] as const;
export function pose(f: number, rank = 0) {
  return {
    top: lerpKeys([[1, 0], [2, 39], [4, 62], [6, 106], [10, 153], [15, 177], [20, 190], [30, 202], [45, 208.5]], f),
    label: lerpKeys([[1, 0], [3, .49], [6, .79], [10, .97], [15, 1]], f),
    spread: lerpKeys([[29, 0], [35, .32], [40, .56], [45, .82], [50, 1], [54, 1.04], [65, 1]], f),
    pop: lerpKeys([[29, 0], [34, .77], [39, 1.11], [49, 1]], f - rank * 11.8),
    labelAlpha: lerpKeys([[43, 0], [55, .45], [74, 1]], f),
    bottom: lerpKeys([[50, 0], [55, .49], [60, .74], [65, .85], [70, .913], [80, .975], [95, 1]], f),
    alpha: lerpKeys([[285, 1], [288, .94], [290, .89], [294, .75], [296, .70], [300, .6], [306, .43], [310, .3], [316, .15], [320, .04], [321, 0]], f)
  };
}
