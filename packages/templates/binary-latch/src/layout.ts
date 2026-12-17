import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 26, outStart: 112, outEnd: 166 };
export const SWITCH = 34;
export const enabledAt = (f: number, initial: boolean) => initial !== (f >= SWITCH - 1e-6);

export function latchAt(f: number, initial: boolean, travel: number) {
  const scale = lerpKeys([
    [2, 0], [3, 62], [4, 111], [5, 144], [6, 167], [7, 185], [8, 198], [10, 218], [12, 233],
    [16, 256], [20, 270], [24, 279], [31, 289], [38, 294], [45, 295], [112, 295], [120, 291],
    [128, 280], [136, 258], [140, 242], [144, 218], [147, 191], [149, 165], [150, 148],
    [151, 125], [152, 91], [153, 38], [154, 0],
  ], f) / 295;
  // 139 号拨钮沿轨道在第 33、34 帧之间越过中心，文字只换一次。
  const p = lerpKeys([[27, 0], [29, 0.04], [30, 0.08], [31, 0.155], [32, 0.3], [33, 0.475], [34, 0.65], [35, 0.76], [36, 0.84], [38, 0.91], [41, 0.965], [46, 1]], f);
  const distance = travel * 0.84;
  return { scale, distance, knob: (initial ? 1 - p : p) * distance };
}
