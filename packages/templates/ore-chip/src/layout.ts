// C279 凿块出物的轨迹（docs/templates/ore-chip.md）。按参考片 507 的帧号量（60 fps，147 帧，1280 × 720，换算到 1920 × 1080）。
// 坐标是参考片像素（1920 × 1080，y 向下）。
// 物品第 0 帧在正中糊着冒出来、冲到 1.06 倍再回到原大；第 50 帧起按实测节奏裂开，左右摇晃，胀到 1.10 倍；
// 第 106 帧碎成一格格的小方块往四面八方飞散，越飞越大、一边往下掉，第 145 帧最后一块飞出画面。
import { terrainParticleAt, type TerrainParticleSeed } from '../../_lib/src/vanilla-particles';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 1, inEnd: 10, outStart: 106, outEnd: 145 };

/** 图标中心、停留时的图标边长（胸甲 14 格宽约 390 像素） */
export const ITEM = { x: 960, y: 540, size: 445 };

/** 物品的缩放（相对停留时）；碎开的那一帧之后不画整件 */
export const ITEM_S: Keys = [
  [-1, 0],
  [0, 0.49],
  [1, 0.835],
  [2, 0.95],
  [3, 1.01],
  [4, 1.04],
  [5, 1.06],
  [7, 1.06],
  [8, 1.02],
  [10, 1],
  [50, 1],
  [60, 1.01],
  [68, 1.027],
  [75, 1.049],
  [84, 1.075],
  [93, 1.091],
  [105, 1.099],
];

/** 各级裂纹首个可见的参考帧。切换放在前一帧与该帧之间，避免子帧把新旧两级混在一起。 */
export const CRACK_TIMES = [50, 62, 68, 72, 76, 80, 85, 89, 93, 99].map((frame) => frame - 0.5);

/** 两肩上沿的斜率换算成角度，屏幕上顺时针为正。碎开前摆幅从 2° 增至 4°。 */
export const ROLL_DEG: Keys = [
  [45, 0],
  [50, -0.39],
  [60, -1.7],
  [65, -2.02],
  [68, -1.76],
  [71, -0.96],
  [73, 0],
  [78, 2.15],
  [80, 2.78],
  [82, 2.98],
  [84, 2.45],
  [85, 1.94],
  [90, -1.94],
  [92, -2.85],
  [93, -3.02],
  [94, -2.76],
  [95, -2],
  [99, 2.88],
  [100, 3.64],
  [101, 4],
  [102, 2.81],
  [104, -2.6],
  [105, -3.91],
];

// 原版粒子种子只在 setup 生成。每一层负责相邻的一个 2 × 2 贴图窗口。
export const SHATTER = {
  frame: 106,
  rules: { uv: 'position', speed: 0.2, size: 1, gravity: 0.028, lift: 0.07 } as const,
};

// 裂开瞬间仍然是带角度的整件。分列靠各列向内收窄，之后才沿深度散开。
// 单位是 640 × 360 下的像素，返回相对画面中心的位置（向下为正）。
export function chipAt(f: number, index: number, seed: TerrainParticleSeed) {
  const age = Math.max(0, f - SHATTER.frame);
  const col = index % 8, row = Math.floor(index / 8);
  const unit = ITEM.size / 3 * lerpKeys(ITEM_S, SHATTER.frame);
  const cell = unit / 8;
  const turn = lerpKeys([[0, -3.9], [2, -2.2], [5, 0]], age) * Math.PI / 180;
  const split = lerpKeys([[0, 1], [2, .7], [6, 0]], age);
  const depth = Math.min(1, age / 9);
  const u = (col - 3.5) * cell, v = (row - 3.5) * cell;
  const x0 = u * Math.cos(turn) - v * Math.sin(turn);
  const y0 = u * Math.sin(turn) + v * Math.cos(turn);
  const pos = terrainParticleAt(seed, age / 60, SHATTER.rules);
  const perspective = 1 / Math.max(.63, 1 - depth * (pos?.[2] ?? seed.z) * .43);
  const flight = Math.max(0, age - .7);
  let x = (x0 + ((col % 2) ? -2.3 : 2.3) * split + flight * (u * .039 + seed.xd * 49)) * perspective;
  let y = (y0 + (row >= 6 ? 4 : -1) * split + flight * (v * .026 - seed.yd * 54 + .24 * flight)) * perspective;
  let width = (cell - 4.5 * split) * perspective * (1 + depth * (seed.quadSize * 12 - 1.08));
  let height = width + 4.5 * split;
  let expiry = Math.min(126, 114 + seed.lifetime * 1.5);
  // 从边界独立追踪的末批碎片。按顶点、速度、重力解析求值，倒播不积累位移。
  const track = flights[index];
  if (track) {
    const [apex, cx, cy, vx, gravity, size, growth, end] = track;
    const dt = f - apex;
    const blend = Math.min(1, Math.max(0, (age - 2) / 10));
    x += (cx + vx * dt - 320 - x) * blend;
    y += (cy + gravity * dt * dt - 180 - y) * blend;
    const span = Math.max(8, size + growth * dt);
    width += (span - width) * blend;
    height += (span - height) * blend;
    expiry = end;
  }
  return { x, y, width, height, turn, visible: f >= 105.5 && f < expiry - .5 && y - height / 2 < 139 };
}

// 仅记录质心和大小。每片的颜色、透明孔洞和裂纹仍取自当前物品。
const flights: Partial<Record<number, readonly [number, number, number, number, number, number, number, number]>> = {
  9: [119, 226, 61, -4.6, .49, 31, .7, 120],
  14: [117, 443, 79, 6.8, .45, 21, .1, 126],
  17: [121, 241, 94, -3.9, .31, 26, .75, 136],
  18: [126, 317, 98, -1.8, .95, 32, 1.25, 133],
  20: [122, 360, 65, 1.47, .4, 18, .27, 146],
  21: [125, 378, 51, 2.67, .6, 21, .48, 139],
  26: [120, 257, 164, -1.81, .42, 15, .2, 145],
  27: [117, 313, 142, -1.55, .23, 15, 0, 144],
  28: [117, 319, 167, 2.25, .49, 28, .97, 134],
  29: [116, 377, 155, 3.12, .375, 17, .1, 136],
  33: [123, 224, 154, -3.24, .28, 21, .14, 141],
  34: [123, 249, 159, -1.67, .32, 17, .09, 146],
  35: [111, 286, 180, -1.51, .234, 14, 0, 139],
  38: [119, 389, 175, 4.15, .28, 15, 0, 137],
  42: [114, 248, 218, -3.61, .41, 23, .28, 133],
  44: [114, 343, 222, 1.7, .37, 18, 0, 133],
  45: [115, 378, 219, 2.9, .3, 18, .12, 134],
};

export const fracturePhase = (f: number) => ({
  broken: f >= SHATTER.frame - .5,
  // 第 125 帧仍有深色断面，126 帧露出物品本色。
  ink: f < 125.5 ? 1 : 0,
  crop: lerpKeys([[106, 1], [110, .82], [119, .25], [126, .05]], f),
});
