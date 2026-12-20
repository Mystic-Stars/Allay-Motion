import { lerpKeys } from '../../_lib/src/ref-track';

// 原片 348，1280×720，60 fps。左上为原点。第 233 帧仍在退场，下一帧直接透明。
export const SEG = { inStart: 1, inEnd: 29, outStart: 216, outEnd: 233 };
export const TITLE = { x: 463, y: 232, size: 6.5, width: 434, space: 2, heightScale: 1.05 };
export const HAMMER = { x: 195, y: 140, width: 187.5, height: 186 };
export const UNIT = 6.25;
export const SLOT = 18 * UNIT;
// 原片胸甲可见宽约 93 px，占物品纹理的 14/16。只改摆放比例，保留替换物品的模型和贴图。
export const ITEM = 106;

/** 用帧中心控制截断，避免 f233 后半束快门提前丢失。 */
export function panelVisible(visible: boolean, frame: number, offset: number) {
  return visible && frame <= SEG.outEnd + 1e-6 && offset < 720;
}
export const SEATS = [
  { key: 'base', x: 307.5, y: 439.75, itemX: 307, itemY: 439, start: 29 },
  { key: 'addition', x: 614.75, y: 440.5, itemX: 614, itemY: 439, start: 1 },
  { key: 'result', x: 978.75, y: 439.75, itemX: 977.5, itemY: 439.5, start: 127 },
] as const;
export const CUES = { enter: 1, place: 41, upgrade: 133, leave: 219 };

// 左侧空白带的灰底上沿。最后半帧只延续当前速度供快门取样。
const SLIDE = [
  [1, 720], [1.25, 683], [1.75, 618], [2, 594], [3, 511], [4, 447], [5, 394], [6, 348], [7, 308], [8, 272], [9, 241], [10, 212],
  [11, 187], [12, 164], [13, 144], [14, 125], [15, 107], [16, 92], [17, 78], [18, 66], [19, 55], [20, 45],
  [21, 36], [22, 29], [23, 22], [24, 16], [25, 11], [26, 7], [27, 4], [28, 2], [29, 0],
  [216, 0], [217, 2], [218, 6], [219, 10], [220, 17], [221, 24], [222, 33], [223, 43], [224, 56],
  [225, 70], [226, 86], [227, 105], [228, 127], [229, 152], [230, 180.5], [231, 213.5], [232, 252], [233, 298],
  [233.5, 323], [234, 720],
] as const;
export function offsetAt(f: number) {
  return lerpKeys(SLIDE, f);
}

// 附料从第一帧就跟随面板。基底起初只有约 2 px，成品起初约 12 px。
const POP = [[0, 0.135], [1, 0.29], [2, 0.46], [3, 0.646], [4, 0.8], [5, 0.94], [6, 1.03], [7, 1.05], [9, 1.047], [11, 1.04], [12, 1.022], [14, 1]] as const;
export function scaleAt(f: number, frame: number, seat: typeof SEATS[number]) {
  if (seat.key === 'addition') return 1;
  if (frame + 1e-6 < seat.start) return 0;
  const age = f - seat.start;
  if (seat.key === 'base' && age < 1) return 0.025 + 0.11 * Math.max(0, age);
  return lerpKeys(POP, age - (seat.key === 'base' ? 1 : 0));
}

// 两张工位里的成品亮面约在弹入后四十帧达到最亮。按物品年龄控制补光。
export function finishLight(f: number) {
  return lerpKeys([[0, .035], [16, .045], [35, .105], [44, .14], [55, .09], [70, .052], [87, .038], [104, .06]], f - SEATS[2].start);
}
