import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 26, outStart: 112, outEnd: 166 };
export const SWITCH = 34;
export const enabledAt = (f: number, initial: boolean) => initial !== (f >= SWITCH - 1e-6);

// 按输出帧中心开关整块面板，快门不能把首笔和末笔带到相邻空帧。
export const plateVisible = (frame: number) => frame >= 3 - 1e-6 && frame < 154 - 1e-6;

export function latchAt(f: number, initial: boolean, travel: number) {
  const scale = lerpKeys([
    [2, 0], [3, 60], [4, 110], [5, 143], [6, 166], [7, 184], [8, 197], [9, 208], [10, 218], [11, 226], [12, 233],
    [14, 245], [16, 255], [20, 269], [24, 279], [30, 289], [34, 291], [38, 293], [45, 295], [112, 295], [120, 291],
    [128, 280], [136, 258], [140, 241], [142, 231], [144, 217], [146, 200], [147, 190], [148, 179], [149, 164], [150, 147],
    [151, 124], [152, 89], [153, 37], [154, 0],
  ], f) / 295;
  // 139 号拨钮沿轨道在第 33、34 帧之间越过中心，文字只换一次。
  const p = lerpKeys([[27, 0], [29, 0.04], [30, 0.08], [31, 0.155], [32, .277], [33, .466], [34, .646], [35, .751], [36, .826], [38, .909], [40, .955], [43, .987], [46, 1]], f);
  const distance = travel * 0.84;
  return { scale, distance, knob: (initial ? 1 - p : p) * distance };
}
