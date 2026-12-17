// 061 穿云：镜头穿过云层的路线、在云里时整个画面白掉的程度。不依赖 ctx 的纯函数，验收测试直接导入。
// 单位是“格”（方块）：云层在 y = 0 到 4 之间，云块 12 × 12 格一块（凭记忆，见 docs/templates/cloud-pass.md）。

import { rand2, vnoise } from '../../_lib/src/shader-hash';

// 没有平飞：游戏里的云只有 4 格厚，平着穿过去只看得到地平线上的一条线（docs/templates/cloud-pass.md 第 5 节）
export type Direction = 'up' | 'down';
export const DIRECTIONS: readonly Direction[] = ['up', 'down'];

export const CLOUD_CELL = 12;
export const CLOUD_HEIGHT = 4;
/** 雾的终点：比它远的云完全看不见 */
export const FOG_END = 220;
/** 抬头（或低头）的角度、画面短边方向上的视角（度）：横屏、方形是竖直视角，竖屏是水平视角 */
export const PITCH = 32;
export const FOV = 70;

/**
 * 竖直视角（度）：横屏、方形是 FOV；竖屏让水平视角是 FOV（竖直视角跟着变大），
 * 不然竖屏只看得见眼前窄窄的一条，穿过的那一团云把画面整个占住，看不到周围的云。
 */
export function verticalFov(aspect: number): number {
  if (aspect >= 1) return FOV;
  return (2 * Math.atan(Math.tan((FOV * Math.PI) / 360) / aspect) * 180) / Math.PI;
}

/**
 * 镜头离开的距离：开头、结尾时所有视线碰到云层都要比雾的终点远，云才完全看不见（首末帧全透明）。
 * 往上看时视线最陡是 PITCH + 竖直视角 / 2（不超过 89°），碰到云层的距离 = 高差 / sin(仰角)。
 */
export function startDistance(vfov = FOV): number {
  const steepest = (Math.min(89, PITCH + vfov / 2) * Math.PI) / 180;
  return FOG_END * Math.sin(steepest) + 8;
}

/**
 * 镜头沿穿云方向的位置（格）：p 是进入阶段的进度时从 −D 走到云层中间，退出阶段从中间走到另一边 D 以外。
 * 越靠近云层走得越慢（三次缓出），在云里那一段看得清楚。
 */
export function approach(p: number, distance: number, middle: number): number {
  const k = 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
  return middle - distance * (1 - k);
}

export function leave(p: number, distance: number, middle: number): number {
  const k = Math.pow(Math.min(1, Math.max(0, p)), 3);
  return middle + distance * k;
}

/**
 * 在云里时整个画面白掉的程度：镜头离云层中间越近越白，剪辑点时（在正中间）为 1。
 * depth 是镜头离云层中间的距离（格），half 是云层的半厚。
 */
export function whiteout(depth: number, half: number): number {
  const x = Math.abs(depth) / (half + 1.5);
  if (x >= 1) return 0;
  return 1 - x * x * (3 - 2 * x);
}

/** 镜头穿过的那一团云落在 CORE_SPAN × CORE_SPAN 格的窗口里 */
export const CORE_SPAN = 9;

/**
 * 镜头穿过的那一团云占哪些格（1 是云）：中心 (cx, cy) 是云图坐标（以云块为单位），半径 3.4 块、按值噪声在 0.7–1.3 倍之间参差。
 * 在 setup 里算好存进贴图，着色器原来每一步视线都要算一个值噪声（核显上的大头）。散列同着色器（shader-hash.ts），
 * 距离用双精度比，和着色器的单精度只在正好压线的格子上可能不同。
 * 最大半径 3.4 × 1.3 = 4.42：中心离 (cx, cy) 不到 4.42 的格子只可能在 floor(cx) − 4 到 floor(cx) + 4 之间（纵向同理）。
 */
export function coreCells(cx: number, cy: number, seed: number): { data: Float32Array; x0: number; y0: number } {
  const x0 = Math.floor(cx) - 4;
  const y0 = Math.floor(cy) - 4;
  const data = new Float32Array(CORE_SPAN * CORE_SPAN);
  const s = (seed ^ 0x5c) >>> 0;
  for (let j = 0; j < CORE_SPAN; j++) {
    for (let i = 0; i < CORE_SPAN; i++) {
      const x = x0 + i;
      const y = y0 + j;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (Math.sqrt(dx * dx + dy * dy) < 3.4 * (0.7 + 0.6 * vnoise(x * 0.45, y * 0.45, s))) data[j * CORE_SPAN + i] = 1;
    }
  }
  return { data, x0, y0 };
}

/**
 * 在云里时画面上缓缓飘过的明暗（值噪声：横向 3 格、纵向 2 格铺满画面，每秒往下飘 0.8 格）的格点值。
 * 在 setup 里算好存进贴图，着色器只按格点插值，不用每个像素算四个散列。散列同着色器（shader-hash.ts）。
 * 横向 3 × vUv.x 在 [0, 3) 里、纵向 2 × vUv.y − 0.8 t 在 (−0.8 duration, 2) 里，插值还要右边、上边一格；四边各多留一格。
 */
export function mistLattice(duration: number, seed: number): { data: Float32Array; x0: number; y0: number; cols: number; rows: number } {
  const x0 = -1;
  const cols = 6;
  const y0 = Math.floor(-0.8 * duration) - 1;
  const rows = 4 - y0;
  const data = new Float32Array(cols * rows);
  const s = (seed ^ 0x3d) >>> 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) data[j * cols + i] = rand2(x0 + i, y0 + j, s);
  }
  return { data, x0, y0, cols, rows };
}
