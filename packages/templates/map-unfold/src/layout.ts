// 023 展开地图的纯函数部分（docs/templates/map-unfold.md）：地图举起、铺满、放下的姿态。
import { MAP_FULL, MAP_INNER } from '../../_lib/src/item-map';

/** 铺满时整张纸的边长：内容区（128 / 142）盖住画面的长边，再大 2% */
export const coverSize = (w: number, h: number): number => ((Math.max(w, h) * MAP_FULL) / MAP_INNER) * 1.02;

/** 举在手里时（还没凑到面前）的缩放 */
export const HELD_SCALE = 0.42;
/** 举起前、放下后的俯仰（弧度）：纸面上边朝远处倒，像平拿在腰前 */
export const HELD_PITCH = -1.05;

export interface Pose {
  /** 纸中心的 y（设计单位） */
  y: number;
  /** 绕 x 轴（弧度），0 正对镜头 */
  pitch: number;
  /** 绕 z 轴（弧度） */
  roll: number;
  /** 相对铺满时的缩放 */
  scale: number;
}

/** 起点（画外下方）的 y：缩小的纸整块在画面下边之外 */
export const startY = (h: number, size: number): number => -(h / 2 + 0.5 * HELD_SCALE * size + 0.04 * h);

// 写成两头加权：k = 0、1 时精确等于 a、b（剪辑点、首末帧的姿态要精确）
const lerp = (a: number, b: number, k: number): number => a * (1 - k) + b * k;
const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * 进入进度 k（已缓动，0–1）时的姿态：前一半从画外举到画面下半、立起来，后一半凑近铺满。
 * k = 1 时正对镜头、缩放 1、在正中（铺满画面）
 */
export function raisePose(k: number, h: number, size: number): Pose {
  const lift = smooth(Math.min(1, k / 0.6));
  const near = smooth((k - 0.35) / 0.65);
  return {
    y: lerp(startY(h, size), 0, lift),
    pitch: lerp(HELD_PITCH, 0, smooth(k / 0.85)),
    roll: lerp(0.1, 0, smooth(k)),
    scale: lerp(HELD_SCALE, 1, near),
  };
}

/** 退出进度 k（0–1）时的姿态：先离开面前缩回手里，再往下放出画面，往另一边歪 */
export function lowerPose(k: number, h: number, size: number): Pose {
  const away = smooth(Math.min(1, k / 0.55));
  const drop = smooth((k - 0.25) / 0.75);
  return {
    y: lerp(0, startY(h, size), drop),
    pitch: lerp(0, HELD_PITCH, smooth(k / 0.9)),
    roll: lerp(0, -0.08, smooth(k)),
    scale: lerp(1, HELD_SCALE, away),
  };
}
