import { lerpKeys } from '../../_lib/src/ref-track';

// C114 参考片 47。保留片头和片尾透明段，默认帧号直接对齐原片。
export const SEG = { inStart: 1, inEnd: 60, outStart: 353, outEnd: 402 };
export const LABELS = [114, 137, 163] as const;
export const CONFIRM = 188;
export const TRACK = 258;
export const clamp = (v: number) => Math.max(0, Math.min(1, v));

// 左边留八个位置，底边加字时先缩字距，最多十个字仍留在外折角内。
export function runeSlot(index: number, count: number) {
  if (index < 8) return { x: -155, y: -156 + 24 * index, size: 21, start: 20 + 7.5 * index };
  const step = Math.min(27, 164 / Math.max(1, count - 9));
  return { x: 13 + (index - 8) * step, y: 156, size: Math.min(21, step - 1), start: 61 + 6 * (index - 8) };
}

export function meters(mode: string, values: readonly number[]) {
  const show = mode === 'always' || (mode === 'auto' && values.some(v => v !== 65));
  const shortest = values.indexOf(Math.min(...values));
  return { show, shortest };
}

export function barAt(f: number, i: number, value: number, shortest: number) {
  const open = clamp((f - LABELS[i]! - 3) / 21);
  const close = clamp((f - 340) / 15);
  const width = TRACK * (value / 100) * (1 - (1 - open) ** 3) * (1 - close ** 2);
  return { width, lit: i === shortest && f >= CONFIRM && f < 340 };
}

// 记录折角两侧的边界，缩放和中心分开取样。展品转角不传给右侧排版。
export function poseAt(f: number, yaw: number) {
  const x = lerpKeys([[17, 473], [85, 472], [95, 471], [100, 467], [106, 459], [110, 452], [114, 442], [118, 427], [122, 409], [126, 390], [130, 371], [135, 355], [140, 338], [145, 326], [150, 315], [155, 307], [160, 299.5], [170, 288.5], [180, 281], [190, 275], [200, 271], [210, 268], [220, 266.5], [240, 265], [280, 263.5], [320, 265.5], [350, 270.5]], f);
  const side = lerpKeys([[17, 402], [42, 404], [68, 411], [85, 408], [100, 400], [120, 391], [143, 387], [165, 389], [190, 393], [210, 397], [240, 401], [280, 404], [305, 404], [325, 399], [350, 390]], f);
  const y = lerpKeys([[17, 245], [70, 242], [110, 242], [130, 245], [180, 243], [210, 243], [350, 244]], f);
  const scale = side / 397;
  const lift = lerpKeys([[25, 400], [35, 328], [42, 233], [49, 113], [55, 62], [64, 23], [72, 7], [85, 0]], f);
  return {
    x, y, scale, lift,
    tilt: lerpKeys([[60, 0], [85, 5.5], [106, 10], [127, 14], [170, 19], [210, 20], [280, 19.5], [355, 17]], f),
    yaw: yaw * (1 - clamp((f - 52) / 88)),
    horizon: lerpKeys([[20, 460], [80, 459], [100, 453], [115, 449], [150, 446], [190, 445]], f),
  };
}

export function copyAt(f: number) {
  const left = lerpKeys([[85, 690], [100, 684], [107, 676], [120, 633], [127, 599], [135, 568], [140, 551], [145, 540], [150, 530], [155, 522], [160, 515], [165, 510], [170, 505], [180, 498], [190, 494], [200, 490], [210, 488]], f);
  const scale = lerpKeys([[103, 1.03], [140, .982], [170, .979], [210, 1], [280, 1.016], [320, 1.006], [350, .98]], f);
  return { left, scale, y: 245 - 101 * scale };
}

// 原片逐字滑入时标题允许越过右侧边缘，显示读数时必须容得下完整的三位数。
export function copyScale(left: number, scale: number, wide: boolean, show: boolean) {
  return wide && show ? Math.min(scale, (952 - left) / 385) : scale;
}

export function letterAt(f: number, start: number, index: number, count: number, title: boolean) {
  const age = f - start - index * (title ? 11 : 17) / Math.max(1, count - 1);
  return {
    rise: lerpKeys([[0, 45], [2, 15], [5, -9], [8, -13], [14, -5], [22, 2], [34, 0]], age),
    alpha: clamp(age / 3),
    size: lerpKeys([[0, .2], [2, .79], [5, 1.12], [12, 1]], age),
  };
}

// 在旋转 45° 的格子上开孔，入场从上中向外扩，退场从左向右扫过。
export function wipeAt(f: number) {
  const leave = f >= SEG.outStart;
  // 逐帧拟合棋盘交界。径向中心在首排孔上方半格，半径按每 390 单位的平方距离增大。
  const radius = lerpKeys([[16, 65], [17, 61.5], [18, 58.2], [19, 52.5], [20, 43.1], [21, 29.7], [22, 15.7], [23, 5.7], [24, 1.2], [25, .2], [26, -.7], [28, -4], [30, -7.4], [33, -12], [38, -20], [43, -29]], f);
  const spread = lerpKeys([[17, 36.5], [18, 41.5], [19, 45.3], [20, 49], [21, 50.3], [22, 46.5], [23, 38.9], [24, 30.8], [25, 24.2], [26, 19.8], [27, 17], [28, 15], [30, 12.4], [33, 10.3], [38, 8.5], [43, 7.5]], f);
  const front = lerpKeys([[353, -80], [354, 102], [355, 163], [356, 211], [357, 279], [358, 359], [359, 457], [360, 566], [361, 697], [362, 842], [363, 1038], [364, 1269], [365, 1560]], f);
  return { front, leave, radius, spread };
}
