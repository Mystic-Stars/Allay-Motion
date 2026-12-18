// 027 信标光柱的纯函数部分：信标方块的大小和位置、光柱各阶段的宽度和上下沿、内层光柱转动时看得见的两个面、贴图滚动。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C027.beacon-beam.test.ts）。
// 坐标是设计单位：原点在舞台中心，+y 向上（默认的正交相机）。

/** 信标方块的边长占舞台短边的比例 */
export const BLOCK_SIZE = 0.14;
/** 信标方块的底边离画面下沿（占短边） */
export const BLOCK_MARGIN = 0.07;
/** 游戏里内层光柱的半边长（格）：0.2；外层光晕 0.25（凭记忆，BeaconRenderer） */
export const INNER_RADIUS = 0.2;
export const OUTER_RADIUS = 0.25;
/** 游戏里外层光晕的不透明度（凭记忆：颜色的 alpha 是 32 / 255 ≈ 0.125） */
export const GAME_GLOW = 0.125;
/** 游戏里每刻：内层光柱绕竖轴转 2.25°、贴图向上滚 0.2 个贴图高（凭记忆） */
export const SPIN_PER_TICK = 2.25;
export const SCROLL_PER_TICK = 0.2;
/** 剪辑点时光柱比要盖住的宽度再宽 2%，上下沿离画面边至少这么多设计单位 */
export const COVER_MARGIN = 1.02;
export const EDGE_MARGIN = 24;

/** 进入阶段里的几段（占进入阶段的比例）：方块升起、光柱射出、变宽 */
export interface InPhases {
  rise: [number, number];
  shoot: [number, number];
  widen: [number, number];
}

/** 有信标方块时先升起方块再射出；没有时直接从画面下沿射出 */
export function inPhases(showBeacon: boolean): InPhases {
  return showBeacon ? { rise: [0, 0.2], shoot: [0.2, 0.45], widen: [0.45, 1] } : { rise: [0, 0], shoot: [0, 0.4], widen: [0.4, 1] };
}

/** 退出阶段：先收窄（0–0.6），再从上往下熄灭（0.6–1） */
export const OUT_NARROW = 0.6;

/** p 在 [a, b] 里的进度，钳制到 [0, 1]；a = b 时 p ≥ b 为 1 */
export function seg(p: number, a: number, b: number): number {
  if (p >= b) return 1;
  if (p <= a) return 0;
  return (p - a) / (b - a);
}

export interface BeaconLayout {
  /** 方块边长 */
  size: number;
  /** 光柱中心的 x */
  x: number;
  /** 方块停好时底边的 y */
  restBottom: number;
  /** 方块完全在画面下面时底边的 y（顶边比画面下沿还低） */
  hiddenBottom: number;
  /** 起始的内层半边长（游戏里的比例：0.2 格） */
  r0: number;
  /** 剪辑点的内层半边长：不论转到什么角度，看得见的内层都盖满画面 */
  rFull: number;
  /** 光柱射满时上沿的 y（画面上沿再往上） */
  top: number;
  /** 没有方块、或方块离开画面后光柱下沿的 y */
  bottom: number;
}

/** origin 是 −1（最左）到 1（最右），方块不出画 */
export function beaconLayout(width: number, height: number, origin: number): BeaconLayout {
  const short = Math.min(width, height);
  const size = BLOCK_SIZE * short;
  const o = Math.max(-1, Math.min(1, origin));
  const x = o * Math.max(0, width / 2 - size);
  const restBottom = -height / 2 + BLOCK_MARGIN * short;
  const hiddenBottom = -height / 2 - size - EDGE_MARGIN;
  const r0 = INNER_RADIUS * size;
  // 转动的正方形看得见的半宽 = r(|cos θ| + |sin θ|) ≥ r，所以 r 只要盖住光柱中心到较远那条画面边的距离
  const rFull = Math.max(x + width / 2, width / 2 - x) * COVER_MARGIN + EDGE_MARGIN;
  return { size, x, restBottom, hiddenBottom, r0, rFull, top: height / 2 + EDGE_MARGIN, bottom: hiddenBottom };
}

/** 变宽：按缓动后的进度 e 在 r0 和 rFull 之间按比例（几何）插值，看起来是匀速地“越来越宽” */
export function widenRadius(e: number, r0: number, rFull: number): number {
  if (e <= 0) return r0;
  if (e >= 1) return rFull;
  return r0 * (rFull / r0) ** e;
}

/** t 时刻光柱和方块的状态 */
export interface BeamState {
  /** 光柱是否画（射出之前、熄灭之后为假） */
  visible: boolean;
  /** 内层半边长 */
  r: number;
  /** 光柱下沿、上沿 */
  base: number;
  top: number;
  /** 方块底边的 y（showBeacon 为假时无意义） */
  blockBottom: number;
}

/**
 * 进入阶段（p 是进入的进度 0–1，ease 是变宽的缓动）：方块从画面下面升起（二次缓出），光柱从方块底部射出、上沿冲出画面（三次缓出），
 * 然后光柱变宽、方块往下落出画面（像镜头顺着光柱往上走），光柱下沿跟着方块底边，最后盖满画面。
 */
export function beamIn(p: number, L: BeaconLayout, showBeacon: boolean, ease: (x: number) => number): BeamState {
  const ph = inPhases(showBeacon);
  const rise = seg(p, ph.rise[0], ph.rise[1]);
  const shoot = seg(p, ph.shoot[0], ph.shoot[1]);
  const w = seg(p, ph.widen[0], ph.widen[1]);
  const e = w <= 0 ? 0 : w >= 1 ? 1 : ease(w);
  const riseE = 1 - (1 - rise) ** 2;
  let blockBottom = L.hiddenBottom + (L.restBottom - L.hiddenBottom) * riseE;
  // 变宽时方块往下落出画面（缓入，越落越快）
  blockBottom += (L.hiddenBottom - L.restBottom) * (w <= 0 ? 0 : w >= 1 ? 1 : w * w);
  const base = showBeacon ? blockBottom : L.bottom;
  const from = showBeacon ? blockBottom + L.size : L.bottom;
  const shootE = 1 - (1 - shoot) ** 3;
  const top = shoot >= 1 ? L.top : from + (L.top - from) * shootE;
  return { visible: shoot > 0, r: widenRadius(e, L.r0, L.rFull), base, top, blockBottom };
}

/** 退出阶段（q 是退出的进度 0–1）：光柱收窄回游戏里的粗细，再从上往下缩回画面下面熄灭。方块不再出现 */
export function beamOut(q: number, L: BeaconLayout, ease: (x: number) => number): BeamState {
  const n = seg(q, 0, OUT_NARROW);
  const f = seg(q, OUT_NARROW, 1);
  // 收窄是变宽倒过来放
  const e = n <= 0 ? 1 : n >= 1 ? 0 : ease(1 - n);
  const top = f >= 1 ? L.bottom : L.top + (L.bottom - L.top) * f * f;
  return { visible: f < 1, r: widenRadius(e, L.r0, L.rFull), base: L.bottom, top, blockBottom: L.hiddenBottom };
}

/**
 * 内层光柱（半边长 r 的正方柱，绕竖轴转了 θ）从正前方看得见的面：返回 [左, 中, 右] 三个 x（相对光柱中心），
 * 左面是 [左, 中]、右面是 [中, 右]；正对时只看得见一个面，中 = 左或右。
 * 角 k 在 xz 平面里的位置是 √2·r·(cos φk, sin φk)，φk = θ + 45° + k·90°（+z 朝镜头）；k 到 k + 1 那个面的法向是 φk + 45°，
 * 法向的 z 分量为正时看得见。
 */
export function coreFaces(r: number, theta: number): [number, number, number] {
  const s = Math.SQRT2 * r;
  const xs: number[] = [];
  for (let k = 0; k < 4; k++) {
    const phi = theta + Math.PI / 4 + (k * Math.PI) / 2;
    xs.push(s * Math.cos(phi));
  }
  let left = Infinity;
  let right = -Infinity;
  for (let k = 0; k < 4; k++) {
    const normalZ = Math.sin(theta + Math.PI / 2 + (k * Math.PI) / 2);
    if (normalZ <= 1e-9) continue;
    const a = xs[k]!;
    const b = xs[(k + 1) % 4]!;
    left = Math.min(left, a, b);
    right = Math.max(right, a, b);
  }
  // 两个看得见的面共用的那个角：四个角里离镜头最近（z 最大）的那个
  let mid = 0;
  let best = -Infinity;
  for (let k = 0; k < 4; k++) {
    const z = Math.sin(theta + Math.PI / 4 + (k * Math.PI) / 2);
    if (z > best) {
      best = z;
      mid = xs[k]!;
    }
  }
  return [left, Math.max(left, Math.min(right, mid)), right];
}

/** t 时刻（秒）内层光柱的转角（弧度）：游戏里 θ = 2.25° × 刻 − 45°，speed 是游戏时间的快慢 */
export function spinAngle(t: number, speed: number): number {
  return ((SPIN_PER_TICK * 20 * speed * t - 45) * Math.PI) / 180;
}

/** t 时刻贴图的竖向偏移（贴图高为 1）：每刻向上滚 0.2，取小数部分 */
export function scrollOffset(t: number, speed: number): number {
  const v = -SCROLL_PER_TICK * 20 * speed * t;
  return v - Math.floor(v);
}
