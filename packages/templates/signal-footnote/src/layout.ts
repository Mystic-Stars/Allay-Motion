// C245，参考片 333，帧号从零开始。保留第 90 帧正文，另加第 91 帧透明端点。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 6, outStart: 84, outEnd: 90 };
export const CUES = [3, 44] as const;

const firstWidth = [
  [0, 232], [3, 236], [8, 240], [11, 243], [20, 246],
  [29, 247], [33, 247], [36, 250], [39, 252], [41, 254],
] as const;
const secondWidth = [
  [42, 204], [46, 209], [50, 213], [55, 217], [60, 219],
  [67, 222], [75, 223], [84, 225], [90, 226],
] as const;
const runeWidth = [
  [42, 204], [46, 238], [50, 268], [55, 303], [60, 330],
  [67, 361], [75, 389], [82, 408], [90, 424],
] as const;

/** 默认断点前后按不同的字重和中心线排版。 */
export function sample(f: number, frame = f) {
  const second = frame >= 42;
  const width = lerpKeys(second ? secondWidth : firstWidth, f);
  const height = second
    ? lerpKeys([[42, 36.5], [55, 37.5], [72, 38], [90, 39]], f)
    : lerpKeys([[0, 29.5], [32, 30], [36, 31], [41, 31.5]], f);
  return {
    second,
    width,
    height,
    center: second ? 180 : 181.8,
    runeWidth: second ? lerpKeys(runeWidth, f) : 0,
    echo: second ? lerpKeys([[42, 1], [55, .64], [67, .32], [80, .12], [90, .04]], f) : 0,
  };
}

export function lineWidth(measured: number, target: number, nominal: number) {
  return Math.min(520, target * measured / nominal);
}

// 量首尾两字和行中竖笔。行中在起跳时先行，收稳时趋近等距，外缘保持不动。
export function trackingAt(f: number, second: boolean) {
  const shift = second
    ? lerpKeys([[42, 2.8], [47, 1.9], [55, 1.3], [70, .45], [90, 0]], f)
    : lerpKeys([[1, 3.9], [8, 2.9], [15, 1.7], [23, .7], [32, 0], [41, -.7]], f);
  const trim = second ? .35 : lerpKeys([[3, 0], [12, 1.5], [29, 1.5], [41, .5]], f);
  return { shift, trim };
}
