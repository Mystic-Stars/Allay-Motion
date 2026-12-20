import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 73, outStart: 311, outEnd: 348 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const EMBERS = { count: 69, life: 53, drift: 0.86, size: 3.1, color: '#F75CE6' };
// 圆孔未触顶时沿中线读左缘，触顶后改用上缘弦长还原半径。
const IRIS = [
  [0, 0], [1, 3], [2, 12], [3, 32], [4, 58], [5, 88], [6, 116], [7, 141], [8, 162], [9, 181],
  [10, 198], [11, 212], [12, 225], [13, 237], [14, 248], [15, 257], [16, 268], [17, 275],
  [18, 284], [19, 291], [20, 297], [21, 304], [22, 309], [23, 315], [24, 320], [25, 325],
  [28, 337], [30, 344], [32, 349], [33, 353], [37, 361], [40, 366], [41, 368], [311, 368],
  [312, 366], [314, 361], [317, 354], [319, 347], [322, 333], [325, 316], [327, 303], [328, 293],
  [329, 285], [330, 274], [331, 264], [332, 251], [333, 237], [334, 221], [335, 203], [336, 183],
  [337, 159], [338, 129], [339, 96], [340, 60], [341, 29], [342, 10], [343, 2], [344, 0],
] as const;

// 每一组从上方淡入，越过静止位置后轻微回升。品分和品级比标题慢。
export function headingAt(f: number, part: 'first' | 'rest' | 'score' | 'rank') {
  if (part === 'score' || part === 'rank') {
    const t = f - (part === 'rank' ? 2 : 0);
    const dy = lerpKeys([[19, -14], [21, -10], [23, -6], [25, -3], [29, -1], [32, 0]], t);
    return { dy, opacity: clamp((t - 19) / 7) };
  }
  const delay = part === 'rest' ? 5 : 0;
  const t = f - delay;
  const dy = lerpKeys([[10, -14], [12, -10], [13, -5], [14, -3], [16, 0], [18, 2], [20, 1], [25, 0]], t);
  const opacity = lerpKeys([[10, 0], [11, 0.14], [12, 0.38], [13, 0.71], [14, 0.94], [16, 1]], t);
  return { dy, opacity };
}

// 顶部紫光先急降，随后缓慢回落。按 x300–324、y10–32 和下半幅暗部的中位色分别拟合。
export function exposureAt(f: number) {
  const top = lerpKeys([[7, 1.82], [10, 1.65], [16, 1.27], [21, 1], [25, 0.87], [30, 0.58],
    [36, 0.43], [45, 0.29], [54, 0.19], [60, 0.1], [73, 0]], f);
  const floor = lerpKeys([[7, 2.1], [12, 1.58], [16, 1.36], [21, 1], [30, 0.53], [54, 0.23], [73, 0]], f);
  return { top, floor };
}

export function identify(f: number) {
  // 秒数换回帧号会有浮点尾差，第四角在 f16 就应完整亮起。
  const corners = [4, 7, 10, 13].map(at => f >= at + 3 - 1e-9 ? 1 : clamp((f - at) / 3));
  const radius = lerpKeys(IRIS, f);
  const zoom = lerpKeys([[1, 1.85], [7, 1.64], [16, 1.25], [25, 1.17], [39, 1.045], [73, 1]], f);
  const angle = lerpKeys([[7, -0.24], [16, -0.05], [21, .095], [25, .132], [39, .219], [56, .269], [73, .276]], f);
  // 顶端亮边和柄心在停留段一起缓慢向右、向下漂动，以两处共同位移为准。
  const x = lerpKeys([[7, 146], [16, 155], [21, 163], [25, 165], [32, 167], [39, 166],
    [56, 165], [73, 165], [110, 164], [155, 162], [190, 161], [225, 161], [270, 165], [310, 164]], f);
  const y = lerpKeys([[7, 0], [16, 5], [21, 4], [32, 2], [39, 1], [56, 0], [73, 0], [110, -2],
    [155, -3], [190, -1], [225, -4], [270, -4], [310, -3]], f);
  return { radius, corners, ready: corners[3] === 1, zoom, angle, x, y, mix: clamp((f - 17) / 8) };
}
export function rowAt(f: number, index: number) {
  if (!identify(f).ready) return 0;
  const start = [10, 30, 53][index]!;
  return clamp((f - start) / 20);
}

// 默认正文含 13 个字素。首行数字在 f25 露出，前面的字已经陆续长到全高。
// 按行内相对位置分配延时，换成长文本时依然在同一帧结束。
export function letterScale(progress: number, index: number, count: number) {
  const delay = 0.7 * (index / Math.max(1, count - 1));
  const age = clamp((progress - delay) / Math.min(0.48, 1 - delay));
  return 1 - (1 - age) ** 1.65;
}

// 标称 72 × 21 的品级条中，字面占 60 × 12。自选长文本仍按宽度收缩。
export function rankFit(width: number, height: number) {
  return Math.min(60 / Math.max(width, 1), 13 / Math.max(height, 1));
}
