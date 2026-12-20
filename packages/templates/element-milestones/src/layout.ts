// C165 元素里程槽的节奏和排布（docs/templates/element-milestones.md）。按参考片 138 的帧号逐帧量（60 fps，840 帧）：
// 一块深紫色的任务条（988 × 255 像素，画面上方居中）第 7 帧起从画面上边滑下来，第 40 帧落定；
// 大字任务名第 18 帧起一个字一个字冒出来（每 2 帧一个），小字说明和“EXP”第 40 帧起同样一个个冒出来；
// 进度条第 126 帧起匀速往右填，第 748 帧填满；在它前头，一段深色的“预览”第 144 帧起更快地往右走，第 424 帧到头。
// 第 794 帧起整条滑回画面上边，第 832 帧没了。
// 量法：640×360 实拍按暗色底边换算到 1080p；进度条沿第 210 行找绿色量长度；字逐帧数；位置和颜色按行列像素段量。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 40, outStart: 793, outEnd: 838 };

/** 屏幕坐标（像素 / 1080，y 向下）→ 设计单位（原点在画面中心，y 向上） */
export const sx = (x: number): number => x - 960;
export const sy = (y: number): number => 540 - y;

/** 底板及饰边以 1080p 为单位。位移从 640×360 的暗色底边换算。 */
export const PANEL = { left: 477, top: 18, right: 1467, bottom: 275 } as const;
export const BANNER = { cx: 606, top: 14, width: 124, height: 220 } as const;
export const TASK_ICON = { cx: 727, cy: 83, size: 49 } as const;
export const EXP_ICON = { cx: 729, cy: 206, size: 46 } as const;
export const TASK_TEXT = { left: 750, cy: 86, px: 3.65, width: 352 } as const;
export const NAME_TEXT = { left: 714, cy: 140, px: 8, width: 422 } as const;
export const EXP_TEXT = { left: 765, cy: 208, px: 4.35, width: 90 } as const;
export const RUNES = { left: 1218, top: 71, px: 3.25, lineGap: 9 } as const;
export const BAR = { left: 883, right: 1372, top: 198.5, bottom: 218.5 } as const;

const LIFT_KEYS: Keys = [
  [6.5, 275], [7, 269], [8, 242], [10, 188], [11, 164], [12, 143], [13, 125], [16, 89],
  [18, 71], [20, 56], [22, 44], [24, 35], [26, 29], [28, 20], [32, 11], [36, 5], [40, 0],
  [793, 0], [795, 5], [798, 8], [801, 11], [804, 17], [807, 23], [811, 35], [814, 47],
  [819, 77], [822, 104], [825, 140], [826, 158], [827, 176], [828, 197], [829, 221],
  [830, 245], [831, 266], [832, 275],
];
/** 字：第一个字在第几帧冒出来、每个字隔几帧、一个字从冒出到长全几帧 */
export const NAME_FROM = 18;
export const LINE_FROM = 40;
export const CHAR_STEP = 2;
export const CHAR_GROW = 2;
/** 小图标出现的帧 */
export const EXP_AT = 39;
export const ICONS_AT = 41;


/** 从字脚向上弹，空格也占节拍。小字分别从 f40、f42 开始。 */
export function glyphPose(f: number, ordinal: number, title: boolean, label = false) {
  const age = f - (title ? NAME_FROM : label ? LINE_FROM : LINE_FROM + 2) - ordinal * (title ? 1.78 : 2.15);
  // 说明和经验标签回弹较快，最后一个字在 f90 前已停稳。
  const y = title
    ? lerpKeys([[0, .2], [2, .8], [5, 1.26], [9, 1.36], [15, 1.2], [23, .96], [31, 1]], age)
    : lerpKeys([[0, .2], [2, .83], [5, 1.32], [9, 1.17], [15, .97], [20, 1]], age);
  return { x: charGrow(0, 0, age + 1.35), y: age < -.4 ? 0 : y };
}

/** 进度条：绿色的起止帧，深色预览的起止帧 */
const FILL_KEYS: Keys = [[126, 0], [300, .28], [700, .92], [748, 1]];
const PREVIEW_KEYS: Keys = [[144, 0], [300, 0.557], [424, 1]];

export interface TaskPose {
  visible: boolean;
  /** 往上让开（像素） */
  lift: number;
  fill: number;
  preview: number;
  frame: number;
}

export function poseAt(t: number, win: Windows): TaskPose {
  const hidden: TaskPose = { visible: false, lift: 0, fill: 0, preview: 0, frame: 0 };
  if (t <= win.in.start || t >= win.out.end) return hidden;
  const f = refFrameAt(t, win, SEG);
  return { visible: f > 6.5 && f < 832, lift: lerpKeys(LIFT_KEYS, f), fill: lerpKeys(FILL_KEYS, f), preview: lerpKeys(PREVIEW_KEYS, f), frame: f };
}

/** 从 from 帧起一个个冒出来的第 i 个字在 f 帧时的大小（0–1） */
export const charGrow = (from: number, i: number, f: number): number => Math.min(1, Math.max(0, (f - from - i * CHAR_STEP) / CHAR_GROW));
