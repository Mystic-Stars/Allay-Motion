// C148 换图记次的节奏（docs/templates/picture-tally.md）。按参考片 127 的帧号逐帧量（60 fps，184 帧）：
// 一块平面方块贴图（300 像素见方）从画面下边斜着升上来，第 86 帧停到画面中心、摆正；第 92 帧起往下落，反向歪着落出画面下边。
// 贴图每 8 帧换一张（第 3、11、19… 帧换），七张轮流；右下的数量一直在涨，大约每 3.3 帧 +1（第 14 帧 8，第 164 帧 54）。
// 量法：每帧和第 0 帧做差，顶边拟合直线求倾角和高度；数量逐帧读。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 3.5, inEnd: 86, outStart: 92, outEnd: 180 };
/** 方块贴图的边长（像素 / 1080；16 个贴图像素，一个 18.75） */
export const FACE = 300;
/** 数量文字：一个字体像素 9 设计单位；字（不含阴影）的右下角在方块中心右 164、下 164 */
export const FONT_PX = 9;
export const COUNT_ANCHOR: readonly [number, number] = [164, -164];
/** 贴图几帧换一张、第一次换在第几帧（参考片） */
export const SWAP_EVERY = 8;
export const FIRST_SWAP = 3;

/** 方块中心的屏幕 y（向下，像素） */
const CENTER_Y_KEYS: Keys = [
  [3.5, 1330], [6, 1170], [10, 1033], [14, 928], [18, 850], [22, 792], [26, 743], [30, 706], [34, 674], [38, 648], [42, 627],
  [46, 608], [50, 593], [54, 580], [58, 570], [62, 561], [66, 554], [70, 549], [74, 544], [78, 542], [82, 541], [86, 540],
  [92, 541], [98, 543], [102, 545], [106, 550], [110, 556], [114, 563], [118, 570], [122, 580], [126, 590], [130, 603],
  [134, 618], [138, 636], [142, 658], [146, 681], [150, 709], [154, 744], [158, 785], [162, 835], [166, 900], [170, 983],
  [174, 1090], [178, 1203], [180, 1270],
];
/** 在画面里的倾角（度，逆时针为正）：升上来时右边高，落下去时左边高 */
const TILT_KEYS: Keys = [
  [3.5, 26], [6, 23], [10, 13], [14, 10], [18, 8.5], [22, 5], [30, 3.5], [42, 2.7], [50, 1], [62, 0.8], [70, 0.4], [78, 0],
  [86, 0], [92, 0], [102, -0.3], [118, -0.7], [126, -2.2], [138, -2.9], [146, -5.4], [154, -6.3], [162, -8.4], [170, -8.7],
  [174, -17], [180, -22],
];
/** 参考片逐帧读出的数量：大约每 3.3 帧 +1 */
const COUNT_KEYS: Keys = [[3.5, 5], [14, 8], [22, 11], [38, 16], [58, 22], [63, 23], [74, 27], [91, 32], [110, 37], [134, 45], [164, 54], [180, 59]];
/** 参考片里的数量从几数到几（用户的 from、to 按这段等比换算） */
export const REF_FROM = 5;
export const REF_TO = 59;

export interface TallyPose {
  visible: boolean;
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
  const hidden: TallyPose = { visible: false, x: 0, y: 0, tilt: 0, image: 0, count: from };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  const raw = lerpKeys(COUNT_KEYS, f);
  const count = Math.floor(from + ((raw - REF_FROM) / (REF_TO - REF_FROM)) * (to - from) + 1e-6);
  return {
    visible: true,
    x: 0,
    y: 540 - lerpKeys(CENTER_Y_KEYS, f),
    tilt: lerpKeys(TILT_KEYS, f),
    // 第 3–10 帧是第一张，第 11 帧换第二张……
    image: Math.max(0, Math.floor((f - FIRST_SWAP) / SWAP_EVERY)),
    count: Math.max(Math.min(from, to), Math.min(Math.max(from, to), count)),
  };
}

/** 第 i 次换贴图（i ≥ 1；第 i + 1 张出现）的时刻（秒），供挂音效；超出这一次的长度时为 null */
export function swapAt(i: number, win: Windows): number | null {
  const f = FIRST_SWAP + i * SWAP_EVERY;
  if (i < 1) return null;
  if (f >= SEG.outEnd) return null;
  return timeAtRef(f, win, SEG);
}

/** 出现的时刻 */
export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart + 0.5, win, SEG);
