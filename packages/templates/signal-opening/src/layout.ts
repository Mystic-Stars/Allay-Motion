// C244，参考片 327。首尾各留一帧快门余量，时间轴包含两个端点。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 20, outStart: 118, outEnd: 139 };
export const CUES = [2, 55, 127] as const;

// 左右字距在加速段变化比字高快，两条轨道分别拟合。
const introWidth = [
  [1, 133], [3, 137], [7, 141], [12, 143], [20, 146], [28, 147],
  [42, 149], [46, 150], [48, 152], [50, 155], [52, 158],
] as const;
const titleWidth = [
  [53, 270], [55, 282], [58, 298], [60, 310], [63, 324], [66, 338],
  [69, 347], [72, 358], [75, 366], [78, 373], [81, 379], [84, 383],
  [87, 386], [90, 389], [94, 392], [99, 395], [108, 396],
] as const;
const titleHeight = [[53, 35], [57, 36], [61, 37.5], [65, 39], [72, 40], [81, 41], [99, 42.5]] as const;
const wipe = [
  [118, 643], [119, 638], [120, 627], [121, 607], [122, 580], [123, 542],
  [124, 493], [125, 436], [126, 358], [127, 240], [128, 82], [129, 1], [130, -16],
] as const;

// 可见字素按引句六次起跳分配；空格只影响间距。
export function entry(index: number, count: number) {
  const rank = 5 * index / Math.max(count - 1, 1);
  const start = lerpKeys([[0, 0], [1, .5], [2, 1.9], [3, 4], [4, 7], [5, 13]], rank);
  const end = lerpKeys([[0, 1], [1, 2], [2, 3.3], [3, 6], [4, 11], [5, 20]], rank);
  return { start, end };
}

export function sample(f: number, frame = f) {
  const second = frame >= 53;
  return {
    second,
    width: lerpKeys(second ? titleWidth : introWidth, f),
    height: second ? lerpKeys(titleHeight, f) : lerpKeys([[1, 33], [42, 33.5], [48, 34], [52, 36]], f),
    edge: lerpKeys(wipe, frame),
    softness: lerpKeys([[118, 2], [123, 16], [125, 26], [127, 44], [128, 36], [130, 1]], frame),
  };
}

export function lineWidth(measured: number, target: number, nominal: number) {
  return Math.min(520, target * measured / nominal);
}

// 单字栅格化时，纯空格只返回占位窄格。恢复四个字体像素的词间进位。
export function advance(cells: number, whitespace: boolean, spread: number) {
  return whitespace ? Math.max(8, cells) : cells + Math.max(0, spread - 1);
}

/** 线性采样会把首末半格的边缘染亮。按设计像素扣掉溢出的覆盖宽度。 */
export function inkSize(columns: number, state: ReturnType<typeof sample>) {
  const w = lineWidth(columns, state.width, state.second ? 130 : 62);
  const trim = state.second ? 1 : 0;
  return { width: Math.max(0, w - trim), height: state.height - trim * .5 };
}
