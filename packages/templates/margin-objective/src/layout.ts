import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 40, outStart: 148, outEnd: 178 };
export function objectiveAt(f: number) {
  return {
    scale: lerpKeys([[0, 268], [5, 280], [10, 320], [15, 350], [20, 366], [25, 374], [35, 384], [54, 384], [60, 378], [64, 362], [66, 352], [68, 350]], f) / 350,
    x: lerpKeys([[0, -4], [10, 0], [20, 3], [35, 4], [64, 3], [65, 9], [67, 19], [68, 25], [70, 35], [72, 33], [74, 23], [76, 0], [78, -8], [80, -10], [84, -3], [86, 1], [90, 5], [95, 1], [100, 0]], f),
    bottom: lerpKeys([[0, 6], [5, 12], [10, 43], [12, 56], [15, 67], [18, 75], [20, 81], [25, 86], [30, 91], [35, 95], [40, 96], [55, 96], [64, 92]], f),
    angle: lerpKeys([[9, -0.32], [17, -0.2], [27, 0.08], [36, -0.035], [47, 0], [61, 0], [70, -0.96], [76, -0.6], [80, 0.27], [86, 0.1], [96, 0]], f),
    icon: lerpKeys([[7, 0], [10, 0.36], [15, 0.76], [20, 0.87], [35, 1]], f),
    wipe: lerpKeys([[151, 1.18], [155, 0.95], [157, 0.72], [159, 0.48], [160, 0.3], [161, 0.01], [162, -0.11], [163, -0.19]], f),
  };
}
export const completed = (frame: number) => frame >= 68 - 1e-6;
export function marginLayout(width: number, stageWidth: number, right: boolean) {
  const x = (stageWidth * 0.445 - width / 2) * (right ? 1 : -1);
  return { x, rule: x + (width / 2 + 13) * (right ? 1 : -1), left: x - width / 2 };
}
