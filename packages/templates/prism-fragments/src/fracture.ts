// 裂片所在的平面沿桶面取 24×24 单位，中心为原点，Y 向下。
// 两圈结点按 76、77 帧的断口位置定，所有相邻片共享同一个交点。
export type Point = readonly [number, number];
const origin: Point = [0, 0];
const inner = [
  [-1, -4], [1, -3], [3, -4], [3, 0], [4, 2], [3, 3], [2, 3],
  [0, 4], [-1, 4], [-2, 2], [-3, 1], [-4, -2], [-3, -3],
] as const;
const middle = [
  [-1, -7], [2, -9], [4, -8], [7, -4], [9, -1], [7, 2], [7, 5],
  [3, 5], [2, 7], [0, 7], [-2, 6], [-3, 3], [-6, 4], [-6, 1],
  [-7, -1.5], [-6, -3], [-6, -5], [-4, -7],
] as const;
const outside = [
  [-2, -12], [3, -12], [7, -12], [12, -12], [12, -8], [12, -5], [12, -1],
  [12, 2], [12, 5], [12, 9], [12, 12], [6, 12], [2, 12], [-1, 12],
  [-5, 12], [-8, 12], [-12, 12], [-12, 8], [-12, 4], [-12, 1],
  [-12, -3], [-12, -6], [-12, -12], [-8, -12], [-4, -12],
] as const;

export interface Shard {
  polygon: readonly Point[];
  center: Point;
  aim: Point;
  path?: string;
}

const CENTERS: Record<string, Point> = {
  leftTip: [-8.5, -1.3], rightTip: [7.7, 5.6], rightEdge: [8.2, 0.8], crest: [0.25, -5.75], base: [0.17, 10.17],
  leftWing: [-8.1, -3.5], leftGill: [-8.2, -9.2], rightWing: [8.2, -3.8], rightGill: [7.2, -10.3],
};

// 第 84 帧各片的落点（640×360），决定初速度和散开方向。细长的棱片单独保留。
function shard(polygon: readonly Point[], x: number, y: number, path?: string): Shard {
  const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
  const cy = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
  const center: Point = (path ? CENTERS[path] : undefined) ?? [cx, cy];
  return { polygon, center, aim: [x, y], path };
}

const hubAims: readonly Point[] = [
  [322, 158], [345, 149], [339, 171], [346, 191], [352, 202], [340, 212], [327, 213],
  [309, 214], [308, 206], [303, 186], [304, 168], [292, 165], [294, 153],
];

// 索引在每一圈内顺时针增加。折角处多切一条边，左右两侧的细条也参与翻转。
function pattern() {
  const a = inner;
  const b = middle;
  const c = outside;
  return [
    ...hubAims.map(([x, y], i) => shard([origin, a[i]!, a[(i + 1) % a.length]!], x, y)),
    // 顶部外圈在桶的两鳃之间几乎全透明。追踪到末帧的是额头这块有墨的面。
    shard([a[0], b[0], b[1], a[1]], 327, 127, 'crest'),
    shard([a[1], b[1], b[2], a[2]], 341, 129),
    shard([a[2], b[2], b[3]], 366, 129),
    shard([a[2], b[3], a[3]], 364, 149),
    shard([a[3], b[3], b[4]], 366, 173),
    shard([a[3], b[4], b[5]], 387, 191),
    shard([a[3], b[5], a[4]], 362, 202),
    shard([a[4], b[5], b[6]], 372, 207),
    shard([a[4], b[6], a[5]], 369, 221),
    shard([a[5], b[6], b[7], a[6]], 359, 235),
    shard([a[6], b[7], b[8]], 348, 236),
    shard([a[6], b[8], b[9], a[7]], 323, 228),
    shard([a[7], b[9], b[10], a[8]], 312, 231),
    shard([a[8], b[10], b[11], a[9]], 305, 233),
    shard([a[9], b[11], a[10]], 283, 210),
    shard([a[10], b[11], b[12], b[13]], 269, 216),
    shard([a[10], b[13], b[14]], 256, 204),
    shard([a[10], b[14], a[11]], 289, 177),
    shard([a[11], b[14], b[15], a[12]], 266, 179),
    shard([a[12], b[15], b[16]], 269, 142),
    shard([a[12], b[16], b[17]], 277, 132),
    shard([a[12], b[17], b[0], a[0]], 300, 135),

    shard([b[0], c[0], c[1]], 324, 107),
    shard([b[0], c[1], b[1]], 328, 112),
    shard([b[1], c[1], c[2], b[2]], 356, 104),
    shard([b[2], c[2], c[3]], 379, 106, 'rightGill'),
    shard([b[2], c[3], c[4]], 383, 114),
    shard([b[2], c[4], b[3]], 371, 124),
    shard([b[3], c[4], c[5]], 386, 133),
    shard([b[3], c[5], b[4]], 392, 165, 'rightWing'),
    shard([b[4], c[5], c[6]], 406, 164),
    shard([b[4], c[6], c[7], b[5]], 411, 192, 'rightEdge'),
    shard([b[5], c[7], c[8], b[6]], 396, 211),
    shard([b[6], c[8], c[9]], 410, 245, 'rightTip'),
    shard([b[6], c[9], c[10], c[11]], 376, 244),
    shard([b[6], c[11], b[7]], 368, 247),
    shard([b[7], c[11], b[8]], 357, 251),
    shard([b[8], c[11], c[12]], 345, 277),
    shard([b[8], c[12], b[9]], 342, 263),
    shard([b[9], c[12], c[13]], 322, 283, 'base'),
    shard([b[9], c[13], c[14], b[10]], 299, 265),
    shard([b[10], c[14], b[11]], 285, 251),
    shard([b[11], c[14], c[15]], 278, 244),
    shard([b[11], c[15], b[12]], 264, 250),
    shard([b[12], c[15], c[16]], 255, 246),
    shard([b[12], c[16], c[17]], 247, 236),
    shard([b[12], c[17], c[18], b[13]], 248, 220),
    shard([b[13], c[18], c[19]], 243, 206),
    shard([b[13], c[19], b[14]], 234, 188),
    shard([b[14], c[19], c[20]], 207, 190, 'leftTip'),
    shard([b[14], c[20], c[21]], 238, 173),
    shard([b[14], c[21], b[15]], 247, 158, 'leftWing'),
    shard([b[15], c[21], b[16]], 244, 155),
    shard([b[16], c[21], c[22]], 241, 144),
    shard([b[16], c[22], c[23]], 251, 112, 'leftGill'),
    shard([b[16], c[23], b[17]], 265, 119),
    shard([b[17], c[23], c[24]], 269, 102),
    shard([b[17], c[24], c[0], b[0]], 295, 109),
  ];
}

export const SHARDS = pattern();

// 用户指定小片数时，射线在正方形边界处分段，四个角也包含在内。
export function fracture(count: number, seed: number) {
  if (count === SHARDS.length) return SHARDS;
  const step = 2 * Math.PI / count;
  const angle = (i: number) => step * (i + 0.125 * Math.sin(seed + (i % count) * 3.7));
  const corner = Math.PI / 4;
  function edge(theta: number): Point {
    const x = Math.cos(theta);
    const y = Math.sin(theta);
    const extent = 12 / Math.max(Math.abs(x), Math.abs(y));
    return [x * extent, y * extent];
  }
  return Array.from({ length: count }, (_, i) => {
    const start = angle(i);
    const end = angle(i + 1);
    const polygon: Point[] = [origin, edge(start)];
    for (let k = -1; k <= 4; k++) {
      const theta = corner + k * 2 * corner;
      if (theta > start && theta < end) polygon.push(edge(theta));
    }
    polygon.push(edge(end));
    const direction = (start + end) / 2;
    return shard(polygon, 320 + 68 * Math.cos(direction), 180 + 56 * Math.sin(direction));
  });
}
