// 025 入画的纯函数部分：画的尺寸（格）、一格多大、相机的起止距离和路径、各段的时刻。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C025.painting-zoom.test.ts）。
// 坐标是设计单位：原点在画面中心，+y 向上，+z 朝镜头；画的正面在 z = 0，墙在 z = −厚度。
// ctx.createStageCamera 的相机在 z = D0 时 z = 0 平面恰好填满舞台（D0 = 舞台高 / 2 / tan(视角 / 2)）。

/** 画的尺寸（格，宽 × 高），对照过 26.1.2 的 data/minecraft/painting_variant/*.json */
export const PAINTINGS = {
  kebab: [1, 1],
  aztec: [1, 1],
  alban: [1, 1],
  bomb: [1, 1],
  plant: [1, 1],
  wasteland: [1, 1],
  pool: [2, 1],
  courbet: [2, 1],
  sea: [2, 1],
  sunset: [2, 1],
  creebet: [2, 1],
  wanderer: [1, 2],
  graham: [1, 2],
  match: [2, 2],
  bust: [2, 2],
  stage: [2, 2],
  void: [2, 2],
  skull_and_roses: [2, 2],
  wither: [2, 2],
  fighters: [4, 2],
  changing: [4, 2],
  skeleton: [4, 3],
  donkey_kong: [4, 3],
  bouquet: [3, 3],
  sunflowers: [3, 3],
  backyard: [3, 4],
  pond: [3, 4],
  pointer: [4, 4],
  pigscene: [4, 4],
  burning_skull: [4, 4],
} as const satisfies Record<string, readonly [number, number]>;
export type Painting = keyof typeof PAINTINGS;
export const PAINTING_NAMES = Object.keys(PAINTINGS) as Painting[];

/** 自己的图片用的画框比例（格） */
export const IMAGE_SHAPES = {
  '1x1': [1, 1],
  '2x1': [2, 1],
  '1x2': [1, 2],
  '4x3': [4, 3],
  '3x4': [3, 4],
  '16x9': [4, 2.25],
} as const satisfies Record<string, readonly [number, number]>;
export type ImageShape = keyof typeof IMAGE_SHAPES;
export const IMAGE_SHAPE_NAMES = Object.keys(IMAGE_SHAPES) as ImageShape[];

/** 画的厚度：1 个贴图像素（1/16 格，凭记忆） */
export const PAINTING_DEPTH = 1 / 16;
/** 剪辑点时画比画面大 2%（四边都在画外） */
export const COVER = 1.02;

/** 舞台的相机距离 D0 */
export function stageDistance(height: number, fovDeg: number): number {
  return height / 2 / Math.tan((fovDeg * Math.PI) / 360);
}

/** 一格的边长（设计单位）：相机在 D0、正对着画时画盖满舞台 */
export function blockUnit(width: number, height: number, size: readonly number[]): number {
  const [w = 1, h = 1] = size;
  return COVER * Math.max(width / w, height / h);
}

/**
 * 起始时相机离画多远（D0 的倍数）：画较大的那个方向占画面的比例是 start。
 * 不超过 maxZoom（MAX_ZOOM）。
 */
export function startZoom(width: number, height: number, size: readonly number[], start: number, maxZoom = MAX_ZOOM): number {
  const [w = 1, h = 1] = size;
  const B = blockUnit(width, height, size);
  const ratio = Math.max((w * B) / width, (h * B) / height);
  return Math.max(1, Math.min(maxZoom, ratio / Math.max(0.05, start)));
}

/** 起点最远是 D0 的几倍（竖屏里挂横的大画时要退得很远） */
export const MAX_ZOOM = 30;

/**
 * 相机的远裁剪面：ctx.createStageCamera 给的是 D0 + 8 × 舞台长边，竖屏挂横画时不够远，改成起点距离的两倍再加墙的大小。
 * 墙和画都不做深度测试（按 renderOrder 画），远近裁剪面只管裁掉。
 */
export function farPlane(D0: number, zoom: number, wallSpan: number): number {
  return Math.max(D0, D0 * zoom * 2 + wallSpan);
}

/** 相机起点偏离正前方的角度（弧度）：横 10°、竖 4°，看得见画的厚度；退出时偏到另一边 */
export const OFFSET_YAW = (10 * Math.PI) / 180;
export const OFFSET_PITCH = (4 * Math.PI) / 180;

export interface CameraPose {
  x: number;
  y: number;
  z: number;
}

/**
 * 相机的位置（一直看着画的中心 (0, 0, 0)）：e = 0 在起点（zoom × D0 远、偏一个角度），e = 1 正对着画、离 D0。
 * 距离按对数插值（匀速地放大），偏移跟着距离一起收回来。side 是 +1（进入）或 −1（退出偏到另一边）。
 */
export function cameraPose(e: number, D0: number, zoom: number, side: number): CameraPose {
  const k = e <= 0 ? 0 : e >= 1 ? 1 : e;
  const d = D0 * Math.exp(Math.log(zoom) * (1 - k));
  const off = 1 - k;
  return { x: side * d * Math.tan(OFFSET_YAW) * off, y: d * Math.tan(OFFSET_PITCH) * off, z: d };
}

/** 进入阶段：墙淡入 [0, 0.22]，画在 0.26 挂上（游戏里画是一下子出现的），镜头推进 [0.3, 1] */
export const WALL_IN: readonly [number, number] = [0, 0.22];
export const PLACE_AT = 0.26;
export const PUSH: readonly [number, number] = [0.3, 1];
/** 退出阶段：镜头拉远 [0, 0.7]，墙和画一起淡出 [0.6, 1] */
export const PULL: readonly [number, number] = [0, 0.7];
export const WALL_OUT: readonly [number, number] = [0.6, 1];

export function seg(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p >= b) return 1;
  if (p <= a) return 0;
  return (p - a) / (b - a);
}

/**
 * 透视下 z = 0 平面上一点 (x, y) 投到画面上的位置（相机在 pose、看着原点、上方向 +y），单位是设计单位、
 * 以画面中心为原点、和舞台同一个比例（z = 0 平面在 D0 处恰好是舞台大小）。测试用来核对剪辑点画盖满画面。
 */
export function project(pose: CameraPose, D0: number, x: number, y: number, z = 0): [number, number] {
  // 相机的基：前方 f = −pose / |pose|，右 r = f × up，上 u = r × f
  const len = Math.hypot(pose.x, pose.y, pose.z);
  const f = [-pose.x / len, -pose.y / len, -pose.z / len];
  let r = [f[1]! * 0 - f[2]! * 1, f[2]! * 0 - f[0]! * 0, f[0]! * 1 - f[1]! * 0];
  const rl = Math.hypot(r[0]!, r[1]!, r[2]!);
  r = [r[0]! / rl, r[1]! / rl, r[2]! / rl];
  const u = [r[1]! * f[2]! - r[2]! * f[1]!, r[2]! * f[0]! - r[0]! * f[2]!, r[0]! * f[1]! - r[1]! * f[0]!];
  const v = [x - pose.x, y - pose.y, z - pose.z];
  const depth = v[0]! * f[0]! + v[1]! * f[1]! + v[2]! * f[2]!;
  const sx = v[0]! * r[0]! + v[1]! * r[1]! + v[2]! * r[2]!;
  const sy = v[0]! * u[0]! + v[1]! * u[1]! + v[2]! * u[2]!;
  return [(sx / depth) * D0, (sy / depth) * D0];
}
