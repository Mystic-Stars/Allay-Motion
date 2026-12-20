// C162，原片 46，640 × 360 坐标。端点 0、215 计入 216 帧。
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 75, outStart: 189, outEnd: 214 };
export const CUES = [18, 206] as const;
export const CELL = 3.88;
export const PLATE_HEIGHT = 50.32;

// 沿底签上部没有笔画的一行测覆盖宽度。收拢时高度始终不变。
const opening: Keys = [
  [6.5, 0], [7, .34], [8, .83], [9, 2.16], [10, 4.8], [11, 9.8], [12, 20.8],
  [13, 36.1], [14, 57.5], [15, 81.4], [16, 99.6], [18, 130.5], [20, 157.7],
  [22, 182], [24, 203.65], [26, 222.8], [28, 239.7], [30, 254.5], [32, 267.5],
  [34, 278.7], [36, 288.4], [38, 296.7], [40, 303.6], [42, 309.3], [44, 313.9],
  [46, 317.4], [48, 319.9], [50, 321.6], [52, 322.8], [54, 323.7], [56, 323.8],
  [189, 323.8], [191, 323], [193, 319.8], [195, 314], [197, 304.7], [198, 298.3],
  [199, 290.6], [200, 281.1], [201, 269.5], [202, 255.2], [203, 237.1], [204, 213.8],
  [205, 182.4], [206, 138], [207, 80.4], [208, 34.6], [209, 12], [210, 2.6], [211, 0],
];
const scale: Keys = [
  [18, .8], [21, .845], [25, .878], [30, .91], [36, .938], [46, .966],
  [54, .986], [64, .996], [75, 1], [189, 1],
];
// 整行收紧量的一半，按字序摊到每个字心。
const tightening: Keys = [
  [18, 92], [20, 81.3], [21, 76.7], [22, 71.5], [23, 66.6], [24, 62.2], [26, 54.6],
  [28, 48.1], [30, 41.6], [32, 36.3], [34, 31.7], [36, 26.7], [38, 23], [40, 19.1],
  [42, 15.9], [44, 13.4], [46, 11.2], [48, 8.9], [50, 7.4], [54, 4.7], [58, 2.4],
  [62, 1.3], [66, .6], [70, .3], [75, 0],
];
const growth: Keys = [[0, 0], [1, .11], [2, .33], [3, .6], [4, .78], [5, .91], [6, .97], [8, 1]];

// 横向色带的进度由起色、浅色交汇处和尾色共同决定。
const tintStart: Keys = [
  [29, 1.16], [33, .79], [35, .69], [39, .43], [43, .22], [47, .052], [51, -.105],
  [55, -.21], [62, -.26], [80, -.22], [100, -.19], [126, -.16], [189, -.16],
];
const junction: Keys = [
  [29, 1.95], [33, 1.35], [35, 1.24], [39, 1.02], [43, .865], [47, .748], [51, .654],
  [55, .595], [62, .54], [80, .544], [126, .55],
];
const cyanEnd: Keys = [[35, 1.9], [43, 1.34], [47, 1.28], [51, 1.21], [55, 1.14], [62, 1.073], [126, 1.025]];

/** 字距半格，词间多留两格半。长句连同两侧内边距等比缩小。 */
export function layout(widths: readonly number[]) {
  let right = 0;
  const offsets = widths.map(width => {
    const start = right;
    right += width + .5;
    return start + width / 2;
  });
  const width = Math.max(0, right - .5) * CELL;
  const plate = width + 48.32;
  const fit = Math.min(1, 540 / plate);
  return { centers: offsets.map(x => x * CELL - width / 2), width, plate, fit };
}

export function sample(f: number) {
  const plate = lerpKeys(opening, f) / 323.8;
  return {
    plate,
    // 开合的短竖线偏右半像素，宽签和完整文字仍以舞台中心定位。
    plateX: lerpKeys([[6, .46], [12, .46], [22, 0], [205, 0], [208, .37], [211, 0]], f),
    scale: f < SEG.outStart ? lerpKeys(scale, f) : plate,
    tightening: lerpKeys(tightening, f),
    start: lerpKeys(tintStart, f),
    middle: lerpKeys(junction, f),
    end: lerpKeys(cyanEnd, f),
  };
}

export function glyphAt(f: number, index: number, count: number, center: number, width: number, state = sample(f)) {
  const order = count > 1 ? index / (count - 1) : .5;
  const delay = lerpKeys([[0, 0], [.33, 3.4], [.67, 7.7], [1, 12]], order);
  const age = f - 18 - (count > 1 ? delay : 0);
  const size = state.scale * lerpKeys(growth, age);
  const squeeze = state.tightening * Math.min(1, width / (71 * CELL));
  const x = center * state.scale - (order * 2 - 1) * squeeze + .4 * state.scale;
  return {
    x,
    baseline: -5.6 + 15.6 * state.scale - .23 * (1 - Math.min(1, state.scale)),
    size,
    alpha: lerpKeys([[0, 0], [1, .25], [2, .82], [3, 1]], age),
  };
}

/** 亮带往左经过整行，同一字内部也有到达时间差。 */
export function glint(f: number, x: number) {
  const age = f - 116.4 + 10.25 * x;
  return lerpKeys([[-5.1, 0], [-4, .18], [-3, .68], [-2, .92], [-1, 1], [1.5, 1], [3, .89], [4, .52], [5, .09], [5.7, 0]], age);
}
