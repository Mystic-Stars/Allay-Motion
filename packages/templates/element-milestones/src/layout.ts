// C165 元素里程槽的节奏和排布（docs/templates/element-milestones.md）。按参考片 138 的帧号逐帧量（60 fps，840 帧）：
// 一块深紫色的任务条（988 × 255 像素，画面上方居中）第 7 帧起从画面上边滑下来，第 40 帧落定；
// 大字任务名第 18 帧起一个字一个字冒出来（每 2 帧一个），小字说明和“EXP”第 40 帧起同样一个个冒出来；
// 进度条第 126 帧起匀速往右填，第 748 帧填满；在它前头，一段深色的“预览”第 144 帧起更快地往右走，第 424 帧到头。
// 第 794 帧起整条滑回画面上边，第 832 帧没了。
// 量法：每帧和第 0 帧做差求包围盒，取底边的高度；进度条沿第 210 行找绿色量长度；字逐帧数；位置和颜色按行列像素段量。
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 6.5, inEnd: 40, outStart: 793, outEnd: 832 };

/** 屏幕坐标（像素 / 1080，y 向下）→ 设计单位（原点在画面中心，y 向上） */
export const sx = (x: number): number => x - 960;
export const sy = (y: number): number => 540 - y;

/** 任务条（落定时的屏幕坐标） */
export const PANEL = { left: 478, top: 18, right: 1466, bottom: 273 } as const;
/** 外描边宽、里面那圈细线离外缘多远和多宽 */
export const OUTLINE = 4;
export const INNER_INSET = 15;
export const INNER_LINE = 4;
/** 旗帜：宽 100、顶边在屏幕 y 4、中心 x 600 */
export const BANNER = { cx: 600, top: 4, width: 100 } as const;
/** 小图标（中心、边长） */
export const TASK_ICON = { cx: 730, cy: 83, size: 40 } as const;
export const EXP_ICON = { cx: 728, cy: 206, size: 36 } as const;
/** 文字：左缘、竖直中心、一个字体像素多大 */
export const TASK_TEXT = { left: 752, cy: 85, px: 3.6 } as const;
export const NAME_TEXT = { left: 717, cy: 136, px: 8.2 } as const;
export const EXP_TEXT = { left: 762, cy: 207, px: 4.2 } as const;
/** 右边的符文（附魔台的标准银河字母），左上角和字体像素 */
export const RUNES = { left: 1222, top: 66, px: 3, lineGap: 14 } as const;
/** 进度条 */
export const BAR = { left: 882, right: 1371, top: 199, bottom: 218 } as const;

/** 整条往上让开多少（像素，落定时 0） */
const LIFT_KEYS: Keys = [
  [6.5, 273], [7, 265], [8, 241], [9, 209], [10, 185], [11, 161], [12, 145], [13, 129], [14, 113], [15, 97], [16, 89], [17, 81],
  [18, 73], [19, 65], [20, 57], [22, 49], [24, 41], [26, 33], [28, 25], [31, 17], [36, 9], [40, 0],
  [793, 0], [797, 8], [803, 16], [807, 24], [809.5, 32], [811.5, 40], [813.5, 48], [815.5, 56], [817, 65], [818, 73], [819, 81],
  [820, 89], [821, 97], [822, 105], [823, 113], [824, 129], [825, 145], [826, 153], [827, 177], [828, 193], [829, 217],
  [830, 241], [831, 265], [832, 273],
];
/** 字：第一个字在第几帧冒出来、每个字隔几帧、一个字从冒出到长全几帧 */
export const NAME_FROM = 18;
export const LINE_FROM = 40;
export const CHAR_STEP = 2;
export const CHAR_GROW = 2;
/** 小图标出现的帧 */
export const ICONS_AT = 42;
/** 进度条：绿色的起止帧，深色预览的起止帧 */
const FILL_KEYS: Keys = [[126, 0], [748, 1]];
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
  return { visible: true, lift: lerpKeys(LIFT_KEYS, f), fill: lerpKeys(FILL_KEYS, f), preview: lerpKeys(PREVIEW_KEYS, f), frame: f };
}

/** 从 from 帧起一个个冒出来的第 i 个字在 f 帧时的大小（0–1） */
export const charGrow = (from: number, i: number, f: number): number => Math.min(1, Math.max(0, (f - from - i * CHAR_STEP) / CHAR_GROW));
