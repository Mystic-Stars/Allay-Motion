// C250 棱片碎物的轨迹（docs/templates/prism-fragments.md）。按参考片 39 的帧号量（60 fps，155 帧；和第 0 帧做差找连通块，
// 仓库外 scratchpad 的 blobs.py）。坐标是参考片像素（1920 × 1080，y 向下），图标中心按包围盒上沿往下 216 像素算。
// 物品第 5 帧从画面下边冒上来、减速停在正中（第 60 帧）；第 74 帧从正中偏上一点裂出放射状的白色裂缝（第 76 帧长全），
// 第 77 帧沿裂缝碎成一块块带贴图的玻璃碎片（三角、四边），先贴在一起、再越飘越快地往外散开、一边在立体里翻转，
// 第 100 帧起陆续缩没，第 148 帧最后一片没了。
import type { Keys, RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 4.5, inEnd: 60, outStart: 74, outEnd: 148.5 };

/** 停留时的图标边长（蝾螈桶 12 格宽约 328 像素） */
export const ITEM_SIZE = 437;

/** 图标中心（x 一直在正中） */
export const ITEM = {
  x: 960,
  y: [
    [4.5, 1300],
    [6, 1132],
    [8, 1020],
    [10, 940],
    [12, 876],
    [14, 828],
    [16, 784],
    [18, 752],
    [20, 720],
    [24, 672],
    [28, 636],
    [32, 608],
    [36, 588],
    [40, 572],
    [50, 548],
    [60, 540],
  ] as Keys,
};

/** 裂开前后整件抖几下：[参考帧, dx, dy]（参考片像素，y 向下），每一帧跳到下一个位置（不插值），量的是包围盒中心相对停留时的偏移 */
export const SHAKE: readonly (readonly [number, number, number])[] = [
  [69, 0, -2],
  [70, 2, 0],
  [71, -2, 4],
  [72, 6, -4],
  [73, 0, -8],
  [74, 0, 2],
  [75, -4, 10],
  [76, 0, 0],
];

/** 某一参考帧的抖动偏移（没在抖时为 0） */
export function shakeAt(f: number): readonly [number, number] {
  let out: readonly [number, number] = [0, 0];
  for (const [at, dx, dy] of SHAKE) if (f >= at) out = [dx, dy];
  return out;
}

/** 裂缝：从哪一点放射出去（参考片像素）、最粗处的宽、第几帧开始、几帧长全、第几帧收掉（碎片已经飞开） */
export const CRACKS = { x: 960, y: 535, width: 5, start: 74, grow: 2, end: 80 };

/**
 * 裂纹网：从裂缝中心放射出去几道线，每道线上几个交点（离中心的距离，以图标边长为 1）；
 * 线的角度、交点的角度和距离各抖多少（占一道线的间隔 / 占距离的比例）；相邻四个交点围成的一块有多大的概率保持四边形（其余沿一条对角线切成两个三角）
 */
export const FRACTURE = {
  rays: 12,
  rings: [0.1, 0.2, 0.32, 0.46, 0.62, 0.85],
  angleJitter: 0.5,
  pointJitter: 0.35,
  radiusJitter: 0.25,
  keepQuad: 0.35,
};

/** 碎开：时刻是参考片帧号，速度是参考片像素 / 秒，时间按参考帧算 */
export const SHARDS = {
  frame: 76,
  /** 离裂缝中心越远晚几帧开始飞 */
  spread: 0,
  /** 往外飘的速度：base + perDist × 离中心的距离（按半个图标归一），再乘 1 ± speedJitter / 2；方向抖 angleJitter 弧度。
   * 参考片碎片散成中间空的环（中间的也飞得一样快），所以 base 为主 */
  base: 650,
  perDist: 150,
  speedJitter: 0.5,
  /** 竖直方向的速度再乘这个：往上的、往下的分开（参考片里碎片往两边散得比上下远） */
  up: 0.6,
  down: 0.6,
  /** 整片往左漂的速度（参考片像素 / 秒，按环的中心逐帧量：每帧约 2.6 像素） */
  drift: -157,
  angleJitter: 0.5,
  /** 速度先在 ramp 秒内起来，再按 e^(−drag·t) 衰减（参考片的环匀速变大，drag 为 0）；往下的加速度从第 gravityFrom 帧起才有 */
  ramp: 0.04,
  drag: 0,
  gravity: 1500,
  gravityFrom: 76,
  /** 翻转的角速度（弧度 / 秒，转轴随机） */
  spinMin: 2.5,
  spinMax: 6,
  /** 从第 fadeFrom 帧到第 fadeTo 帧陆续缩没，每片用 shrink 帧缩没；开始缩的时刻按 u^fadeCurve 分布（u 均匀） */
  fadeFrom: 97,
  fadeTo: 148.5,
  fadeCurve: 1.1,
  shrink: 6,
};

/** 碎片受的光：方向（y 向上、z 朝镜头）、环境光、高光的强度和锐度（平放时高光为 0）；漫反射的强度由平放时正好是原色反推 */
export const LIGHT = { x: -0.45, y: 0.6, z: 0.66, ambient: 0.45, specular: 0.5, shininess: 24 };
