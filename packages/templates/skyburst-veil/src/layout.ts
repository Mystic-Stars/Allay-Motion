import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 244，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 1, inEnd: 23, outStart: 27, outEnd: 66 };
export const CUT = 25;

// 自建粒子「棋格星火」：每条射线一颗前景星和一串沿路径留下的小星。
export const SPARK = {
  rays: 54, trail: 4, minDepth: 0.74, maxDepth: 1.08, trailSpacing: 1.3,
  shade: 0.56, cells: 6, drift: 0.027, tailMin: 34, tailMax: 44, emberStart: 23,
  squareAt: 44, crossAt: [53,52,46],
  // 第一簇是圆角菱形，内侧十字随爆心拉开，之后分解为射线。
  heart: [[1,0],[1.75,28],[2,29],[3,39],[4,57],[5,73],[7,95],[9,110],[11,91],[12,54],[13,0]],
  grid: [[2,17],[3,19],[4,13],[5,11],[7,7],[13,5]],
  // 前景大星留下主体，远处星屑在 47–52 帧先变细。
  emberScale: [[40,1],[47,.81],[52,.78],[55,1]],
  // 三颗前景星的中心相对于舞台中心，记录参考帧、横坐标、纵坐标、单格宽。
  near: [
    [[1,2,13,0],[14,19,-33,8],[25,29,-66,12],[40,45,-105,22],[47,61,-85,28],[52,76,-48,34],[55,86,-10,37]],
    [[1,2,13,0],[14,45,-37,8],[25,78,-85,13],[40,128,-124,22],[47,174,-107,29],[52,214,-78,35],[54,237,-64,37]],
    [[1,2,13,0],[14,42,52,8],[25,73,77,13],[40,118,109,24],[47,150,178,28]],
  ],
  radius: [[1,0],[2,29],[4,57],[7,100],[10,143],[14,199.5],[18,247],[23,316],[28,385],[36,502],[48,710],[66,880]],
  size: [[1,0],[2,16],[7,42],[11,63],[14,78],[19,87],[23,97],[28,114],[32,149],[36,195],[40,128],[47,75],[52,70],[54,70],[55,72],[56,16],[64,12],[66,0]],
} as const;

export function nearStar(f: number, index: number) {
  const track = SPARK.near[index]!;
  const last = track[track.length - 1]!;
  let i = 1;
  while (i < track.length - 1 && f > track[i]![0]) i++;
  const a = track[i - 1]!, b = track[i]!;
  const t = Math.max(0, Math.min(1, (f-a[0])/(b[0]-a[0])));
  return { x: a[1]+(b[1]-a[1])*t, y: a[2]+(b[2]-a[2])*t, cell: f>last[0]+.5 ? 0 : a[3]+(b[3]-a[3])*t };
}

export function firework(f: number) {
  return { heart:lerpKeys(SPARK.heart,f), grid:lerpKeys(SPARK.grid,f),
    emberScale:lerpKeys(SPARK.emberScale,f), radius: lerpKeys(SPARK.radius, f), size: lerpKeys(SPARK.size, f), y: 13 + SPARK.drift * (f - 2) ** 2 };
}
