// C207。对名牌左右边、塔尖和底座分别量取，缩放中心在画面中心。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

const SEG: RefSegments = { inStart: 1, inEnd: 20, outStart: 94, outEnd: 121 };
export const TAG_FONT_PX = 8.06;
export const TAG_X = -3.7;
export const TAG_TOP = 354;
export const TOWER_Y = -11.5;
export const TOWER_HEIGHT = 555;
export const TOWER_WIDTH = 350;
export const OVERSHOOT = 0.089;

const SCALE: Keys = [
  [3.5, 0], [4, 0.009], [5, 0.038], [6, 0.151], [7, 0.36], [8, 0.574],
  [9, 0.715], [10, 0.81], [11, 0.891], [12, 0.949], [13, 1.006],
  [14, 1.055], [15, 1.089], [16, 1.087], [17, 1.047], [18, 1.014], [19, 1.002], [20, 1],
  [94, 1], [96, 0.997], [98, 0.989], [100, 0.976], [102, 0.955], [103, 0.94],
  [104, 0.922], [105, 0.9], [106, 0.875], [107, 0.845], [108, 0.809], [109, 0.765],
  [110, 0.714], [111, 0.652], [112, 0.574], [113, 0.475], [114, 0.358], [115, 0.232],
  [116, 0.13], [117, 0.061], [118, 0.02], [119, 0],
];

export function scaleAt(t: number, win: Windows, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const frame = refFrameAt(t, win, SEG);
  const scale = lerpKeys(SCALE, frame);
  return frame < SEG.inEnd && scale > 1 ? 1 + (scale - 1) * (overshoot / OVERSHOOT) : scale;
}

// f6–10 上升过程中名牌和塔脚同步低于等比投影。进入停点前归零，退出略微上移。
const DROP: Keys = [
  [4, 0], [5, .5], [6, 2.4], [7, 4], [8, 2.4], [9, 1.6], [10, 1], [12, .4], [14, 0],
  [105, 0], [110, -.6], [113, -1], [116, -.5], [118, 0],
];
export function dropAt(t: number, win: Windows) {
  return lerpKeys(DROP, refFrameAt(t, win, SEG));
}

export const appearAt = (win: Windows): number => timeAtRef(4, win, SEG);
