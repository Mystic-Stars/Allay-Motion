// C148 换图记次的节奏（docs/templates/picture-tally.md）。按参考片 127 的帧号逐帧量（60 fps，184 帧）：
// 一块平面方块贴图（300 像素见方）从画面下边斜着升上来，第 86 帧停到画面中心、摆正；第 92 帧起往下落，反向歪着落出画面下边。
// 贴图约每 8 帧换一张（第 3、11、19… 帧换），七张轮流；右下的数量一直在涨，大约每 3.3 帧 +1（第 14 帧 8，第 164 帧 54）。
// 量法：每帧和第 0 帧做差，顶边拟合直线求倾角和高度；数量逐帧读。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 86, outStart: 92, outEnd: 182 };
export const FACE = 300;
export const FONT_PX = 9.75;
export const COUNT_ANCHOR: readonly [number, number] = [174, -170];

// 斜边中段沿法线找梯度峰，避开右下数字。中心与倾角同步减速，出画段独立取样。
const CENTER_Y_KEYS: Keys = [
  [2, 1312], [4, 1242], [6, 1172], [8, 1099], [10, 1033], [12, 976], [14, 927], [16, 885], [18, 849],
  [20, 818], [22, 790], [24, 765], [26, 743], [30, 704], [34, 673], [38, 647], [42, 625], [46, 607],
  [50, 591], [54, 578], [58, 568], [62, 559], [66, 553], [70, 547], [74, 544], [78, 541], [86, 540],
  [92, 540], [98, 542], [102, 545], [106, 549], [110, 554], [114, 561], [118, 569], [122, 578],
  [126, 589], [130, 602], [134, 618], [138, 635], [142, 656], [146, 681], [150, 709], [154, 744],
  [158, 785], [160, 809], [162, 836], [164, 866], [166, 900], [168, 938], [170, 983], [172, 1034],
  [174, 1092], [176, 1156], [178, 1219], [180, 1275], [182, 1330],
];
const TILT_KEYS: Keys = [
  [3, 30.5], [6, 25.8], [10, 20], [14, 15.8], [18, 12.6], [22, 10.2], [26, 8.3], [30, 6.7],
  [34, 5.5], [38, 4.4], [42, 3.5], [50, 2.2], [58, 1.3], [66, 0.5], [78, 0], [92, 0],
  [102, -0.2], [110, -0.5], [118, -1.2], [126, -1.9], [134, -3.2], [142, -4.7], [150, -6.9],
  [154, -8.2], [158, -10.1], [162, -12], [166, -14.6], [170, -18], [174, -22.4], [178, -27.2], [181, -30],
];

// 第 44、156 帧才换草方块。声音和画面按同一张表取事件。
export const IMAGE_FRAMES = [3, 11, 19, 27, 35, 44, 51, 59, 67, 75, 83, 91, 99, 107, 115, 123, 131, 139, 147, 156, 163, 171, 179] as const;
// 反旋转后逐帧读取白色数字。首尾在画幅外的几次按相邻节拍延伸。
const COUNT_FRAMES = [
  3, 6, 9, 12, 15, 19, 22, 25, 29, 32, 35, 38, 42, 45, 48, 51, 55, 58, 61, 65, 68, 71, 74, 78, 81,
  84, 88, 91, 94, 97, 101, 104, 107, 111, 114, 117, 120, 124, 127, 130, 134, 137, 140, 143, 147, 150,
  153, 156, 160, 163, 166, 169, 173, 176, 179,
];
const COUNT_KEYS: Keys = COUNT_FRAMES.map((frame, i) => [frame, i / (COUNT_FRAMES.length - 1)] as const);

export interface TallyPose {
  visible: boolean;
  shine: number;
  /** 方块中心（设计单位，原点在画面中心，+y 向上） */
  x: number;
  y: number;
  tilt: number;
  /** 第几张贴图（从 0 起，调用方按张数取模） */
  image: number;
  /** 数量 */
  count: number;
}

/** t 时刻的样子；from、to 是用户的起止数量 */
export function poseAt(t: number, win: Windows, from: number, to: number): TallyPose {
  const hidden: TallyPose = { visible: false, shine: -1, x: 0, y: 0, tilt: 0, image: 0, count: from };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  if (f < 3 - 1e-6 || f >= 181 - 1e-6) return hidden;
  const count = from + Math.sign(to - from) * Math.floor(lerpKeys(COUNT_KEYS, f) * Math.abs(to - from) + 1e-6);
  let image = 0;
  while (image + 1 < IMAGE_FRAMES.length && f + 1e-6 >= IMAGE_FRAMES[image + 1]!) image++;
  return {
    visible: true,
    shine: 0.86 + (f - 88) * 0.102,
    x: -1.5,
    y: 540 - lerpKeys(CENTER_Y_KEYS, f),
    tilt: lerpKeys(TILT_KEYS, f),
    image,
    count,
  };
}

export function swapAt(i: number, win: Windows): number | null {
  const f = IMAGE_FRAMES[i];
  return i < 1 || f === undefined ? null : timeAtRef(f, win, SEG);
}

export const appearAt = (win: Windows): number => timeAtRef(4, win, SEG);
