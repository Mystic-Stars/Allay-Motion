import { lerpKeys } from '../../_lib/src/ref-track';

// 原片 348，1280×720，60 fps。左上为原点。原片在退场中途结束，补到第 238 帧全透明。
export const SEG = { inStart: 1, inEnd: 29, outStart: 216, outEnd: 238 };
export const TITLE = { x: 463, y: 232, size: 6.58, width: 434 };
export const HAMMER = { x: 195, y: 139, width: 187.5, height: 189 };
export const UNIT = 6.25;
export const SLOT = 18 * UNIT;
// 原片胸甲可见宽约 93 px，占物品纹理的 14/16。只改摆放比例，保留替换物品的模型和贴图。
export const ITEM = 106;

/** 退场的最后一帧连同其所有快门子帧都应透明。 */
export function panelVisible(visible: boolean, frame: number, offset: number) {
  return visible && frame < SEG.outEnd - 1e-6 && offset < 720;
}
export const SEATS = [
  { key: 'base', x: 307.5, y: 439.75, itemY: 441, start: 29 },
  { key: 'addition', x: 614.75, y: 440.5, itemY: 443, start: 1 },
  { key: 'result', x: 978.75, y: 439.75, itemY: 442.5, start: 127 },
] as const;
export const CUES = { enter: 1, place: 41, upgrade: 133, leave: 219 };

// 用左缘 x=40 处灰度跨过 108 的位置追踪面板上沿，出画后的五帧按末段加速度延伸。
const SLIDE = [
  [1, 720], [2, 592], [3, 514], [4, 449], [5, 395], [6, 350], [7, 308], [8, 271], [9, 241], [10, 212],
  [11, 187], [12, 164], [13, 144], [14, 125], [15, 107], [16, 92], [17, 78], [18, 66], [19, 55], [20, 45],
  [21, 36], [22, 29], [23, 22], [24, 16], [25, 11], [26, 7], [27, 4], [28, 2], [29, 0],
  [216, 0], [217, 2], [218, 6], [219, 10], [220, 17], [221, 24], [222, 33], [223, 43], [224, 56],
  [225, 70], [226, 87], [227, 105], [228, 128], [229, 152], [230, 182], [231, 213], [232, 253], [233, 299],
  [234, 354], [235, 420], [236, 499], [237, 596], [238, 720],
] as const;
export function offsetAt(f: number) {
  return lerpKeys(SLIDE, f);
}

// 附料从第一帧就跟随面板。基底起初只有约 2 px，成品起初约 12 px。
const POP = [[0, 0.135], [1, 0.29], [2, 0.46], [3, 0.646], [4, 0.8], [5, 0.94], [6, 1.025], [7, 1.05], [9, 1.04], [12, 1.02], [14, 1]] as const;
export function scaleAt(f: number, frame: number, seat: typeof SEATS[number]) {
  if (seat.key === 'addition') return 1;
  if (frame + 1e-6 < seat.start) return 0;
  const age = f - seat.start;
  if (seat.key === 'base' && age < 1) return 0.025 + 0.11 * Math.max(0, age);
  return lerpKeys(POP, age - (seat.key === 'base' ? 1 : 0));
}
