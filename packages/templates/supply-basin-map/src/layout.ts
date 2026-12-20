import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 120，60 fps。按静止时的头像中心记录，不把略有偏差的间距规整到正多边形上。
export const SEG = { inStart: 1, inEnd: 54, outStart: 245, outEnd: 290 };
export const CENTERS = [
  [322,85],[368,92],[405,123.5],[416,164],[417,203],[405,241],[365,270],
  [320.5,279.5],[275,268],[237,236],[226.5,195],[225.5,154],[243.5,114],[281.5,91],
] as const;
const rise = [
  [1,360],[2,354],[3,347],[4,342],[5,337],[6,329],[7,317],[8,301],[9,280],[10,254],[11,228],[12,203],
  [13,182],[14,163],[15,147],[16,132],[17,120],[18,109],[19,99],[20,90],[21,82],[22,74],
  [23,68],[24,62],[25,56],[26,51],[27,46],[28,42],[29,38],[30,34],[31,31],[32,28],[33,25],
  [34,22],[35,20],[36,17],[37,15],[38,13],[39,12],[40,10],[41,9],[42,7],[43,6],[44,5],
  [45,4],[46,3],[47,3],[48,2],[49,1],[52,1],[53,0],[245,0],[246,1],[247,2],[248,4],
  [249,7],[250,10],[251,14],[252,18],[253,24],[254,31],[255,39],[256,48],[257,58],
  [258,71],[259,85],[260,102],[261,121],[262,146],[263,177],[264,219],[265,275],[266,340],[267,403],
] as const;

export function pose(f: number) {
  return {
    // 第 3 帧仅有暗纸边，第 266 帧仍有亮边，余下 25 帧留空。
    visible: f >= 2.5 && f < 266.5,
    y: lerpKeys(rise, f),
    zoom: lerpKeys([[34,1.2],[38,1.2],[48,1.19],[58,1.17],[68,1.145],[79,1.11],[93,1.065],[105,1.05],[146,1.015],[245,1.015]], f),
  };
}

export const firstFrame = (index: number) => 26 + 5 * index;

export function portraitPose(f: number, i: number, count: number, radius: number, zoom: number) {
  const age = f - firstFrame(i);
  const turn = 2 * Math.PI * i / count;
  const [cx, cy] = CENTERS[i]!;
  const x = count === CENTERS.length ? (cx - 320) / 96 : Math.sin(turn);
  const y = count === CENTERS.length ? (cy - 180) / 96 : -Math.cos(turn);
  // 小半径时也给相邻头像留出间隙。大半径按入场最大缩放限制在纸窗内。
  const distance = Math.min(125, radius * zoom);
  const gap = count === CENTERS.length ? 37 / 96 : Math.SQRT2 * Math.sin(Math.PI / count);
  const width = Math.min(32 * zoom, distance * gap * .96);
  const scale = lerpKeys([
    [-.65,0],[0,.2],[1,.37],[2,.5],[3,.6],[4,.68],[5,.74],[6,.79],
    [7,.83],[8,.87],[9,.9],[10,.92],[12,.955],[14,.975],[18,.99],[24,1],
  ], age);
  const angle = lerpKeys([[0,45],[1,34],[2,27],[3,21],[4,17],[5,14],[6,11],[7,9],[8,7],[10,4],[14,2],[18,0]], age);
  return { x: x * distance, y: y * distance, side: width * scale, angle: angle * Math.PI / 180 };
}
