import { countAt } from '../../_lib/src/digit-slots';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 36, outStart: 174, outEnd: 188 };
export const AXIS = 70.25;
export const HEIGHT = 214;

// 参考片 148。底页到正页的六条下沿，取第 149 列的暗带与左侧亮边交叉核对。
const PAGES: readonly Keys[] = [
  [[1.55, AXIS], [2, 99], [3, 164], [4, 210], [5, 238], [6, 255], [7, 267], [8, 274], [10, 279], [12, 281], [17, 281]],
  [[3.6, AXIS], [4, 87], [5, 123], [6, 155], [7, 182], [8, 204], [9, 221], [10, 235], [12, 254], [14, 266], [17, 276], [19, 278], [24, 281]],
  [[5.6, AXIS], [6, 85], [7, 112], [8, 140], [9, 165], [10, 184], [12, 214], [14, 236], [16, 252], [19, 266], [22, 274], [25, 278], [31, 281]],
  [[7.7, AXIS], [8, 82], [9, 105], [10, 127], [11, 148], [12, 163], [14, 192], [16, 215], [18, 233], [20, 246], [22, 256], [24, 264], [26, 269], [28, 274], [31, 277]],
  [[10.15, AXIS], [11, 89], [12, 112], [13, 126], [14, 141], [15, 156], [16, 168], [17, 180], [19, 200], [21, 216], [23, 230], [25, 240], [27, 247]],
  [[16.03, AXIS], [17, 97], [18, 120], [19, 142], [20, 162], [21, 180], [22, 197], [23, 211.7],
    [24, 224.3], [25, 235], [26, 244.5], [27, 252.8], [28, 259.7], [29, 265.5], [30, 270.3],
    [31, 274], [32, 277.3], [33, 279.8], [34, 281.9], [36, 284.5], [39, 285.9], [41, 285.55],
    [44, 284.25], [48, 282.05], [52, 280.35], [56, 279.13], [60, 278.7], [64, 279.04],
    [68, 279.95], [72, 281.13], [76, 282.25], [80, 283.2], [85, 283.97], [93, 284.25]],
];
export const FRONT = PAGES.length - 1;
const FLARE: Keys = [
  [16, 1.296], [17, 1.29], [18, 1.281], [20, 1.263], [22, 1.237], [24, 1.207],
  [26, 1.177], [28, 1.148], [30, 1.12], [32, 1.094], [35, 1.06], [38, 1.036],
  [40, 1.022], [43, 1.004], [46, .991], [49, .982], [54, .97], [60, .967],
  [65, .97], [71, .978], [77, .989], [85, .997], [93, 1],
];
const SCALE: Keys = [
  [90, 1], [174, 1.004], [175, 1.002], [176, .996], [177, .981], [178, .955],
  [179, .921], [180, .869], [181, .795], [182, .683], [183, .492], [184, .181], [185, .025], [185.7, 0],
];

export function pageAt(f: number, index: number) {
  const keys = PAGES[index]!;
  const height = lerpKeys(keys, f) - AXIS;
  const flare = index === FRONT ? lerpKeys(FLARE, f)
    : lerpKeys([[0, 1.218], [42, 1.213], [93, 1.19], [142, 1.147], [186, 1.09], [211, 1]], height);
  const visible = height > 0 && (index === FRONT || f < keys[keys.length - 1]![0] + .5);
  return { height, flare, scale: lerpKeys(SCALE, f), visible };
}

// 前五页的装订轴与正页不同。第 6、12 帧背页环顶比原实拍低约 6 像素，
// 下沿仅低约 2 像素。轴和高度各自补偿，避免平移时重复增加下沿位移。
export function paperAt(f: number, index: number) {
  const page = pageAt(f, index);
  if (index === FRONT) return { ...page, axis: AXIS };
  const shift = lerpKeys([[2, 6.4], [6, 6], [12, 5.8], [18, 5.3], [28, 5.1]], f);
  const travel = Math.min(1, page.height / 25);
  return {
    ...page, axis: AXIS + shift,
    height: Math.max(0, page.height - (shift - 2) * travel),
  };
}

// 消失点在画面中心。纸张左偏 10.5 像素，翻向镜头时下沿进一步左移。
export function project(page: ReturnType<typeof pageAt>, x: number, y: number) {
  const v = (y - AXIS) / HEIGHT;
  const denominator = page.flare + (1 - page.flare) * v;
  const sx = page.flare / denominator;
  const sy = page.height / HEIGHT * sx / denominator;
  const skew = -(x - 320) * (page.flare - 1) * sx / (HEIGHT * denominator);
  return { x: (x - 320) * sx, y: 180 - AXIS - v * page.height / denominator, sx, sy, skew };
}

// 各格起初只有少数带颜色的像素。箱子、工作台、下界岩和剑比旧曲线早一至四帧。
export const STAMPS = [19, 26, 33, 39, 45, 53] as const;
const ARRIVAL: readonly Keys[] = [
  [[-.4, 0], [0, .08], [1, .445], [2, .665], [3, .794], [4, .89], [5, .946], [7, 1]],
  [[-.4, 0], [0, .075], [1, .354], [2, .636], [3, .786], [4, .878], [5, .94], [7, 1]],
  [[-.35, 0], [0, .04], [1, .423], [2, .65], [3, .79], [4, .89], [5, .95], [7, 1]],
  [[-.35, 0], [0, .055], [1, .45], [2, .685], [3, .82], [4, .897], [5, .95], [7, 1]],
  [[-.35, 0], [0, .04], [1, .37], [2, .62], [3, .78], [4, .866], [5, .938], [8, 1]],
  [[-.43, 0], [0, .272], [1, .628], [2, .766], [3, .858], [4, .92], [5, .967], [7, 1]],
];

export function slotAt(f: number, index: number) {
  const scale = lerpKeys(ARRIVAL[index]!, f - STAMPS[index]!);
  return { x: 143.8 + index * 66.72, y: index === 5 ? 185.1 : 182.65, scale };
}

export function attendanceAt(f: number, before: number, after: number, day: number, daily: boolean) {
  const frame = Math.floor(f + 1e-6);
  const changed = daily && frame >= 87;
  // 第 168、169 帧为 50，第 170 帧已跳到 49，之后恢复每三帧减一。
  const n = Math.floor((frame - 18 + Number(frame >= 170)) / 3);
  const count = daily ? (changed ? after : before) : countAt(n / 55, before, after, (v) => v);
  return { count, date: day + Number(daily && frame >= 81), flip: daily ? lerpKeys([[75, 1], [81, 0], [87, 1]], f) : 1 };
}
