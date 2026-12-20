// 019 末影珍珠传送：珍珠的抛物线、紫色像素幕的阈值、传送门粒子的闭式。不依赖 ctx 的纯函数，验收测试直接导入；
// 着色器里是同样的式子（index.ts 的 CURTAIN、MOTION）。

/** 进入阶段里珍珠落地的时刻占进入阶段的比例：前 35% 飞、后面幕布长满 */
export const LAND_AT = 0.35;

/** 幕布长到格子边上时，一格从 0 长到整格用的覆盖率宽度（像素“啪”地冒出来的那一下） */
export const BAND = 0.06;

/**
 * 珍珠在 u（0–1）时的位置：从 from 到 to 的抛物线，顶点比两端中较高的那个再高 arc。
 * 横向匀速；竖向是过两端、顶点高 arc 的二次曲线（重力下的抛体，闭式）。
 */
export function pearlAt(u: number, from: readonly [number, number], to: readonly [number, number], arc: number): [number, number] {
  const x = from[0] + (to[0] - from[0]) * u;
  const y = from[1] + (to[1] - from[1]) * u + 4 * arc * u * (1 - u);
  return [x, y];
}

/** 点 (x, y) 到舞台（半宽 hw、半高 hh）最远的角的距离 */
export function farthestCorner(x: number, y: number, hw: number, hh: number): number {
  return Math.max(Math.hypot(x + hw, y + hh), Math.hypot(x - hw, y + hh), Math.hypot(x + hw, y - hh), Math.hypot(x - hw, y - hh));
}

/** 进入时一格的阈值：离落点越近越早；r 是 0–1 的随机数，打乱边缘 */
export function thresholdIn(dist: number, maxDist: number, r: number): number {
  // 边缘格可能只露出一个角，格心在画面外。最远一格的距离按 1 算。
  return Math.min(1, dist / Math.max(1e-6, maxDist)) * 0.8 + r * 0.2;
}

/** 退出时一格的阈值：离出现点越远越早消失，幕布向出现点收拢 */
export function thresholdOut(dist: number, maxDist: number, r: number): number {
  return (1 - Math.min(1, dist / Math.max(1e-6, maxDist))) * 0.8 + r * 0.2;
}

/**
 * 一格此刻的大小（0–1，1 是整格）：进入的覆盖率 covIn、退出的覆盖率 covOut（都在 0 到 1 + BAND 之间走）。
 * covIn = 1 + BAND 且 covOut = 0 时（剪辑点）每一格都是整格；covOut = 1 + BAND 时全部消失。
 */
export function cellScale(thrIn: number, thrOut: number, covIn: number, covOut: number): number {
  const grow = Math.min(1, Math.max(0, (covIn - thrIn) / BAND));
  const keep = 1 - Math.min(1, Math.max(0, (covOut - thrOut) / BAND));
  return grow * keep;
}

/**
 * 游戏的传送门粒子（PortalParticle）在年龄 f（0–1）时离出生中心的偏移：先略往外，再收回中心；
 * pos = center + d · (1 − (2f² − f))，竖直方向另外落下 (1 − f) 个单位（drop）。凭记忆。
 */
export function portalOffset(f: number, dx: number, dy: number, drop: number): [number, number] {
  const k = 1 - (2 * f * f - f);
  return [dx * k, dy * k + drop * (1 - f)];
}

/** 传送门粒子的大小随年龄：1 − (1 − f)²，出生时是 0、很快长满 */
export function portalSize(f: number): number {
  const g = 1 - Math.min(1, Math.max(0, f));
  return 1 - g * g;
}

/** 游戏里传送门粒子的颜色（sRGB 0–1）：亮度 b = 0.4–1.0，(0.9b, 0.3b, b)。base 换成参数的颜色时按它乘 b */
export function portalShade(r: number): number {
  return 0.4 + 0.6 * r;
}
