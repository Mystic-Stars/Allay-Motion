import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 60, outStart: 460, outEnd: 523 };

// 红色三角的尖端与名牌分别量测。展开后箭头向下弯，再回转到右下方。
function tip(f: number) {
  return {
    x: lerpKeys([[10, 210], [20, 204], [30, 196], [40, 188], [50, 174], [55, 170], [60, 172], [65, 178], [70, 184], [80, 196], [100, 210], [120, 220], [140, 225], [180, 231], [230, 233]], f),
    y: lerpKeys([[10, 140], [30, 145], [40, 150], [45, 155], [50, 166], [55, 179], [60, 196], [65, 208], [70, 216], [80, 226], [100, 235], [120, 239], [140, 241], [180, 243]], f),
    angle: lerpKeys([[10, 178], [30, 171], [40, 165], [50, 144], [55, 124], [60, 103], [65, 88], [70, 74], [80, 60], [100, 43], [140, 35], [200, 31]], f),
  };
}
export function trackingAt(f: number, delayed: number, travel: number) {
  const target = tip(f), past = tip(delayed);
  const factor = travel / 80;
  const alpha = lerpKeys([[4, 0], [8, 0.41], [12, 0.77], [16, 1], [472, 1], [490, 0.7], [500, 0.51], [510, 0.3], [524, 0]], f);
  return {
    x: 206 + (target.x - 206) * factor,
    y: 140 + (target.y - 140) * factor,
    angle: (180 + (target.angle - 180) * Math.min(1, factor)) * Math.PI / 180,
    lagX: travel ? (past.x - target.x) * factor * 0.16 : 0,
    lagY: travel ? (past.y - target.y) * factor * 0.16 : 0,
    alpha,
    red: lerpKeys([[2, 0], [8, 0.075], [12, 0.19], [16, 0.35], [20, 0.57], [24, 0.76], [29, 1], [472, 1], [480, 0.81], [490, 0.515], [500, 0.25], [510, 0.08], [524, 0]], f),
    curl: factor * lerpKeys([[32, 0], [50, 0.23], [65, 0.65], [90, 0.88], [180, 1]], f),
  };
}
export function letterOpacity(f: number, i: number, count: number) {
  const delay = i * 12 / Math.max(count - 1, 1);
  return lerpKeys([[1, 0], [5, 0.5], [9, 1]], f - delay) * lerpKeys([[472, 1], [501, 0.34], [524, 0]], f);
}
