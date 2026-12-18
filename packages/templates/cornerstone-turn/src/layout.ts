// C117 棱角试块的节奏（docs/templates/cornerstone-turn.md）。按参考片 124 的帧号逐帧量（60 fps，258 帧；和第 0 帧做差求包围盒，
// 角度对着并排的截图调）：第 29–100 帧潜影贝从画面下边翻滚着升上来（先只看得见顶面，边升边往回翻、转到正面）；
// 停着时左右轻轻转一点；第 186–246 帧边往前倒（顶面朝镜头）边掉出画面下边。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 28.5, inEnd: 100, outStart: 186, outEnd: 246 };
/** 一格（16 个贴图像素）多少像素 / 1080 */
export const BLOCK = 400;
/** 盒子中心的屏幕 y（向下，像素）随帧号 */
const CENTER_Y_KEYS: Keys = [[29, 1300], [32, 1178], [40, 932], [48, 770], [56, 667], [64, 606], [72, 567], [80, 554], [88, 548], [100, 554], [124, 556], [186, 556], [196, 576], [204, 634], [212, 681], [220, 753], [228, 854], [236, 1031], [246, 1400]];
const CENTER_X = 958;
/** 往前倒的角度（度，顶面朝镜头为正） */
const PITCH_KEYS: Keys = [[29, 88], [40, 80], [48, 64], [52, 56], [56, 44], [64, 26], [72, 21], [80, 18], [88, 14], [96, 10], [104, 6], [124, 3], [186, 3], [196, 5], [204, 16], [212, 20], [220, 26], [228, 32], [236, 38], [246, 44]];
/** 绕竖轴的角度（度，正的让正面转向画面右边、露出左侧面） */
const YAW_KEYS: Keys = [[29, 0], [48, 0], [56, -20], [64, -40], [76, -36], [88, -24], [100, -8], [112, -2], [124, 2], [150, 10], [186, 8], [246, 8]];
/** 在画面里的歪斜（度，逆时针为正） */
const ROLL_KEYS: Keys = [[29, 0], [44, 6], [52, 20], [56, 18], [60, 12], [68, 4], [80, 0]];

export interface CornerPose {
  visible: boolean;
  /** 盒子中心（设计单位，原点在画面中心，+y 向上） */
  x: number;
  y: number;
  pitch: number;
  yaw: number;
  roll: number;
}

/** t 时刻的样子（1080 高的设计单位） */
export function poseAt(t: number, win: Windows): CornerPose {
  const hidden: CornerPose = { visible: false, x: 0, y: 0, pitch: 0, yaw: 0, roll: 0 };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  return { visible: true, x: CENTER_X - 960, y: 540 - lerpKeys(CENTER_Y_KEYS, f), pitch: lerpKeys(PITCH_KEYS, f), yaw: lerpKeys(YAW_KEYS, f), roll: lerpKeys(ROLL_KEYS, f) };
}

export const appearAt = (win: Windows): number => timeAtRef(29, win, SEG);
