// C208。读帧里五个物品各有独立的缩放支点，不能直接把支点当物品模型中心。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 85, outStart: 274, outEnd: 307 };
export const PILE = [
  { id: 'minecraft:honey_bottle', x: 300.9, y: 186.5, pivotX: 303.8, pivotY: 190.1, tilt: 0, edge: 115.7, order: 5, last: 299 },
  { id: 'minecraft:diamond_sword', x: 369.9, y: 208.8, pivotX: 369.9, pivotY: 208.8, tilt: -45, edge: 115.7, order: 4, last: 303 },
  { id: 'minecraft:totem_of_undying', x: 255, y: 234.4, pivotX: 257.4, pivotY: 235.9, tilt: -55, edge: 115.6, order: 3, last: 301 },
  { id: 'minecraft:diamond_pickaxe', x: 244.2, y: 139.2, pivotX: 249, pivotY: 140, tilt: -21.5, edge: 115.8, order: 1, last: 307 },
  { id: 'minecraft:gold_ingot', x: 335.9, y: 120.6, pivotX: 335.7, pivotY: 120.4, tilt: 218, edge: 115.2, order: 2, last: 305 },
] as const;

// f150 对每件可见区域做仿射配准。偏移量为 640×360 屏内像素，随物件本身缩放，
// 不挪动弹出支点。增益为线性 RGB，只用于对应的默认原版物品。
const OPTICS = [
  { dx: .24, dy: .15, gain: [.931, .955, 1.014] },
  { dx: .18, dy: -.08, gain: [1.054, 1.079, .995] },
  { dx: .3, dy: .42, gain: [.932, .969, 1.022] },
  { dx: -.11, dy: -.44, gain: [1.054, 1.079, .995] },
  { dx: -.54, dy: -.37, gain: [.943, 1.017, 1.05] },
] as const;

export function itemOptics(index: number, id: string) {
  return id === PILE[index]?.id ? OPTICS[index] : undefined;
}

// 按瓶高、剑尖至剑柄和最后一件的面积交叉量测。第 6 个间隔内有最快的一段。
const pop: Keys = [
  [-1, 0], [0, 0.012], [1, 0.032], [2, 0.065], [3, 0.127], [4, 0.245], [5, 0.516],
  [6, 0.812], [7, 0.943], [8, 1.012], [9, 1.054], [10, 1.077], [11, 1.094],
  [12, 1.1], [13, 1.102], [14, 1.101], [15, 1.096], [16, 1.081], [17, 1.062],
  [18, 1.045], [20, 1.025], [23, 1.012], [27, 1.003], [31, 1],
];

// 以每件最后一帧为零点。先鼓起再回缩，收尾两帧还留有能辨认的微小轮廓。
const retreat: Keys = [
  [-26, 1], [-25, 1.001], [-24, 1.005], [-23, 1.011], [-22, 1.018], [-21, 1.033], [-20, 1.05],
  [-19, 1.064], [-18, 1.076], [-17, 1.086], [-16, 1.092], [-15, 1.097], [-14, 1.099], [-13, 1.0997],
  [-12, 1.1], [-11, 1.096], [-10, 1.084], [-9, 1.068], [-8, 1.043], [-7, 1.012],
  [-6, 0.969], [-5, 0.911], [-4, 0.831], [-3, 0.72], [-2, 0.535], [-1, 0.238], [0, 0.057], [0.5, 0],
];

export function pilePose(index: number, t: number, win: Windows) {
  const item = PILE[index]!;
  const f = refFrameAt(t, win, SEG);
  const scale = t <= win.in.start || t >= (win.out.end + win.duration) / 2
    ? 0
    : lerpKeys(pop, f - (2 + index * 13)) * lerpKeys(retreat, f - item.last);
  return {
    x: item.pivotX + (item.x - item.pivotX) * scale,
    y: item.pivotY + (item.y - item.pivotY) * scale,
    scale,
  };
}

export function pileUnit(width: number, height: number, size: number) {
  return Math.min(height / 360, width / (174 + 142 * size), height / (136 + 168 * size));
}
