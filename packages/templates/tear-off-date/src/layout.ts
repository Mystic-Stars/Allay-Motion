// 原片 196，坐标单位为 640 × 360 的像素。各页都绕 y=83 的装订线落下。
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 44, outStart: 129, outEnd: 179 };
const STARTS = [0, 1, 3, 5, 7, 13, 20] as const;
export const FRONT = STARTS.length - 1;
const LOWER: Keys = [
  [0, 83], [1, 85], [2, 87.5], [3, 90], [5, 95], [7, 101], [8, 105], [9, 110],
  [10, 116], [11, 122], [12, 130], [13, 138], [14, 148], [15, 159], [16, 172], [17, 187],
  [18, 204], [19, 223], [20, 245], [21, 268], [22, 283], [23, 285], [24, 280], [25, 274],
  [26, 269], [27, 265], [28, 262], [29, 260], [30, 259], [32, 257], [34, 257], [36, 258],
  [38, 261], [40, 265], [42, 270], [44, 274], [46, 278], [48, 280], [50, 281], [54, 283], [56, 284],
];
const WIDTH: Keys = [
  [0, 1.257], [9, 1.255], [13, 1.25], [15, 1.235], [17, 1.215], [18, 1.2],
  [19, 1.177], [20, 1.15], [21, 1.108], [22, 1.055], [23, 1.008], [24, 0.975],
  [26, 0.947], [28, 0.93], [30, 0.921], [34, 0.92], [38, 0.928], [40, 0.938],
  [43, 0.955], [46, 0.973], [50, 0.993], [56, 1],
];
const EXIT: Keys = [
  [128, 1], [130, 0.997], [133, 0.987], [136, 0.973], [140, 0.945], [143, 0.914],
  [145, 0.891], [147, 0.863], [148, 0.847], [149, 0.831], [150, 0.81], [151, 0.789],
  [152, 0.767], [153, 0.74], [154, 0.711], [155, 0.681], [156, 0.647], [157, 0.606],
  [158, 0.561], [159, 0.509], [160, 0.445], [161, 0.362], [162, 0.24], [163, 0],
];

export const calendarScale = (f: number) => lerpKeys(EXIT, f);

export function pagePose(f: number, index: number) {
  const age = f - STARTS[index]!;
  const next = STARTS[index + 1];
  const height = lerpKeys(LOWER, age) - 83;
  const bottom = lerpKeys(WIDTH, age);
  const visible = height > 0 && (next === undefined || f < next + 23);
  return {
    visible, height, bottom,
    // 下沿在曝光期间扫过的半程。宽度在第一次触底时也迅速回收。
    spread: (lerpKeys(LOWER, age + 0.23) - lerpKeys(LOWER, age - 0.23)) / 2,
    widening: (lerpKeys(WIDTH, age + 0.23) - lerpKeys(WIDTH, age - 0.23)) / 2,
  };
}

// 投影分母随离轴距离变化，物品、文字、格线共享一张纸的透视。
export function project(pose: ReturnType<typeof pagePose>, x: number, y: number) {
  const t = y / 201;
  const stretch = 1 / (1 - t + t / pose.bottom);
  return {
    x: x * stretch,
    y: -pose.height * t * stretch / pose.bottom,
    sx: stretch,
    sy: pose.height / 201 * stretch * stretch / pose.bottom,
  };
}

export function dayCell(i: number) {
  return { x: (i % 5 - 2) * 57.7 - 0.55, y: i < 5 ? 91.6 : 148.6 };
}

// 背页的亮面和下沿黑带相间。越接近水平，投影的厚度越要随纸高一起压缩。
export function sheetLight(index: number) {
  return index === FRONT ? 1 : index % 2 === 0 ? .368 : .645;
}

export function calendarBlur(f: number) {
  const scale = calendarScale(f);
  const shrink = Math.max(0, calendarScale(f - .25) - calendarScale(f + .25));
  return .48 + Math.min(50, 155 * shrink / Math.max(.1, scale));
}

// 物品栏视角的几何中心不同于可见纹理的中心。以格内坐标修正，换物品时一并换锚点。
export function modelOffset(id: string) {
  switch (id) {
    case 'minecraft:chest': return { x: -.45, y: -.15 };
    case 'minecraft:crafting_table': return { x: -.8, y: 0 };
    case 'minecraft:netherrack': return { x: -1, y: -.15 };
    case 'minecraft:diamond_sword': return { x: -.55, y: .5 };
    case 'minecraft:end_portal_frame': return { x: -1, y: -.8 };
    default: return { x: 0, y: 0 };
  }
}
