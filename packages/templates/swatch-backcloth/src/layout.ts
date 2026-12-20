import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 121，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 1, inEnd: 34, outStart: 325, outEnd: 361 };
export const CUT = 180;

// 下沿只负责裁切。木纹始终绕画面中心转动，满幕时纹理仍在反向回摆。
const DROP = [
  [4,-17],[5,-15.4],[6,-13.3],[7,-10.8],[8,-7.7],[9,-4.2],[10,-.2],[11,4.1],[12,9.1],
  [13,14.6],[14,20.5],[15,27],[16,34.1],[17,41.8],[18,50.3],[19,59.4],[20,69.4],[21,80.2],
  [22,92],[23,104.8],[24,118.7],[25,133.8],[26,150.3],[27,168.4],[28,188.1],[29,210],
  [30,234.6],[31,262.3],[32,294.6],[33,333.5],[34,379],
] as const;
// 进入时高度差仅半像素也会把浅斜边的交点推移约九像素。按横向交点反推高度。
const CORNER = [[4,0],[5,.32],[6,.47],[7,.42],[8,.42],[9,.21],[10,.105],[11,.21],[12,.052],[13,0]] as const;
// 分别拟合裁边和板缝。高速退出时右侧有半透明拖尾，木板本身的相位仍可由中部板缝定位。
const EDGE = [[325.25,640],[326,637],[327,629.5],[328,617],[329,597.4],[330,567.4],
  [330.75,536.5],[331,522.9],[331.75,477],[332,455.2],[332.75,387],[333,350.5],
  [333.75,250],[334,204],[334.75,104],[335,64],[335.75,0]] as const;
// 从高覆盖到低覆盖，每隔 1/8 曝光测一次裁边。首尾点延伸到完全覆盖和完全透明。
const trail = [
  [330, 560, 561.8, 563.2, 565, 567, 569.4, 572.1, 574.8, 578],
  [331, 512, 514.2, 516.4, 519.2, 522.1, 525.7, 529.5, 533.8, 539],
  [332, 439, 441.8, 445.2, 449.2, 454.1, 459.8, 465.4, 472.3, 480],
  [333, 326, 330.6, 335.5, 341.8, 349.3, 357.8, 366.8, 376.7, 389],
  [334, 177, 182.2, 188, 195, 203.2, 213.7, 225.1, 238.7, 253],
  [335, 46, 49.6, 53.4, 59.6, 65.8, 73.6, 82.8, 93.7, 107],
] as const;
const slideEdge = [
  ...EDGE.filter(([f]) => f <= 329),
  ...trail.flatMap(([frame, ...positions]) => positions.reverse().map((x, i) => [frame + (i - 4) / 16, x] as const)),
  [335.75, 0],
] as const;
// 下落的曝光形状按帧间位移归一。第 27、33 帧的半覆盖位置分别在板沿上方 0.3、0.63 像素。
const fallPhase = [[-.5,-.5],[-.25,-.2],[-.125,-.12],[0,-.016],[.125,.123],[.25,.34],[.5,.5]] as const;

// 标准快门的子帧间距为 1/16 帧。沿边线积分，短快门不跨帧心，单次预览保持硬边。
export function exposureBand(f: number, center: number, step: number) {
  // 三段映射会带来约 1e-13 帧的浮点误差，端点也应参与曝光积分。
  if (Math.abs(center - Math.round(center)) < 1e-8) center = Math.round(center);
  const slide = center >= 330 && center <= 335;
  const fall = center >= 25 && center <= 33;
  const radius = Math.min(Math.abs(f - center), Math.abs(step) / 32);
  if ((!slide && !fall) || radius < 1e-6) return null;
  const sample = (time: number) => slide ? lerpKeys(slideEdge, time) :
    lerpKeys(DROP, center + step * lerpKeys(fallPhase, (time - center) / step));
  const a = sample(f - radius), b = sample(f + radius);
  const end = Math.abs(step) / 4;
  const c = sample(center - end), d = sample(center + end);
  return { slide, low: Math.min(a, b), high: Math.max(a, b), start: Math.min(c, d), end: Math.max(c, d) };
}
const SLIDE = [[325,640],[326,636.6],[327,629.5],[328,617.5],[329,598.5],[330,568.6],
  [331,524.6],[332,458.6],[333,353.6],[334,209.5],[335,69.5],[335.75,0]] as const;
const REBOUND = [
  [33,-40.9],[33.8,-1],[34,-1.75],[35,-5],[36,-6.72],[37,-8.06],[38,-9.1],[39,-9.9],
  [40,-10.56],[41,-11.06],[42,-11.47],[43,-11.75],[44,-11.97],[45,-12.06],[46,-12.1],
  [47,-12.03],[48,-11.88],[49,-11.59],[50,-11.22],[51,-10.72],[52,-10.06],[53,-9.22],
  [54,-8.1],[55,-6.56],[56,-4.19],[57,-.13],
] as const;
const TURN = [
  [33,.05235],[34,.0266],[35,-.006],[36,-.0174],[38,-.0171],[41,-.0163],[44,-.0146],
  [47,-.0128],[50,-.0103],[54,-.0063],[56,-.0023],[57,0],
] as const;
const ZOOM = [
  [34,1.1],[40,1.0994],[46,1.0981],[54,1.0958],[58,1.0949],[65,1.0898],[70,1.0864],
  [75,1.0804],[80,1.0711],[85,1.0591],[90,1.0364],[95,1.0163],[100,1.0059],[105,1.0024],[112,1],
] as const;

// 首尾空场属于原片时长。按输出帧截断快门，避免 f336 残留右缘。
export function boardVisible(frame: number) {
  return frame >= 5 - 1e-6 && frame < 336 - 1e-6;
}

export function boardPose(f: number, tilt: number) {
  const edge = lerpKeys(DROP, f);
  return {
    edge: edge + lerpKeys(CORNER, f) * tilt / 28,
    right: lerpKeys(EDGE, f), grainRight: lerpKeys(SLIDE, f),
    grainY: f < 33 ? edge - lerpKeys([[20,376.9],[28,376.3],[31,375.6],[33,374.4]], f) : lerpKeys(REBOUND, f),
    slope: Math.tan(lerpKeys(TURN, f) * tilt / 28),
    zoom: lerpKeys(ZOOM, f),
  };
}
