// C206 物件定位签的节奏（docs/templates/locator-tab.md）。按参考片的帧号逐帧量（60 fps，214 帧；和第 0 帧做差求包围盒）：
// 第 7–71 帧一个人物的上半身从画面下边升上来（头顶从 1024 升到 248 像素 / 1080，先快后慢）；
// 第 72 帧切成一个刷怪蛋，右上三个“!”从躺着（偏右 70°）在第 72–80 帧立起来到偏右 18°；
// 第 110–150 帧整体往左下挪一点（左 20、下 36）；第 184–192 帧越来越快地淡出。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 6.5, inEnd: 40, outStart: 184, outEnd: 192 };
/** 第几帧从人物切到刷怪蛋 */
export const SWITCH = 72;
/** 人物：头的边长（像素 / 1080）、头顶的高度（屏幕 y，向下）随帧号的折线 */
export const HEAD_SIZE = 270;
const HEAD_TOP_KEYS: Keys = [[7, 1024], [10, 888], [12, 816], [14, 752], [16, 696], [18, 648], [20, 608], [22, 568], [24, 536], [26, 504], [28, 480], [30, 456], [32, 432], [34, 408], [36, 392], [38, 376], [40, 360], [44, 328], [50, 304], [60, 264], [66, 256], [68, 248], [71, 248]];
/** 人物中心的 x（屏幕，像素） */
const BODY_X_KEYS: Keys = [[7, 980], [12, 940], [16, 960], [40, 964], [60, 976], [71, 980]];
/** 刷怪蛋：高（像素）、中心（屏幕，第 90 帧量）；立稳时 “!” 组的中心相对蛋中心的偏移（+y 向上）和角度（度） */
export const EGG_HEIGHT = 360;
export const EGG_CENTER: readonly [number, number] = [950, 524];
export const MARKS_OFFSET: readonly [number, number] = [132, 146];
export const MARK_REST_TILT = 18;
/** “!” 的角度（帧号，偏离竖直的度数，顺时针为正） */
const MARK_TILT_KEYS: Keys = [[72, 70], [74, 45], [76, 30], [78, 22], [80, 18]];
/** 整体挪动（帧号，像素，+y 向下） */
const DRIFT_X_KEYS: Keys = [[110, 0], [150, -20]];
const DRIFT_Y_KEYS: Keys = [[110, 0], [150, 36]];
/** 淡出（帧号，不透明度；越来越快，第 192 帧已经没了） */
const FADE_KEYS: Keys = [[184, 1], [186, 0.85], [188, 0.6], [189, 0.45], [190, 0.3], [191, 0.15], [192, 0]];

export interface LocatorPose {
  /** 'none'：不见；'figure'：人物；'egg'：刷怪蛋 */
  phase: 'none' | 'figure' | 'egg';
  /** 人物头顶的屏幕坐标（设计单位，+y 向上，原点在画面中心）、人物中心的 x */
  headTop: number;
  figureX: number;
  /** 刷怪蛋整体的位移（设计单位，+y 向上）、“!” 的角度、不透明度 */
  driftX: number;
  driftY: number;
  markTilt: number;
  opacity: number;
}

/** t 时刻的样子（按 1080 高的设计单位，调用方再按画高等比换算） */
export function poseAt(t: number, win: Windows): LocatorPose {
  const none: LocatorPose = { phase: 'none', headTop: 0, figureX: 0, driftX: 0, driftY: 0, markTilt: 0, opacity: 0 };
  if (t <= win.in.start || t >= win.out.end) return none;
  const f = refFrameAt(t, win, SEG);
  if (f < 7) return none;
  if (f < SWITCH) return { ...none, phase: 'figure', headTop: 540 - lerpKeys(HEAD_TOP_KEYS, f), figureX: lerpKeys(BODY_X_KEYS, f) - 960, opacity: 1 };
  const fade = f <= SEG.outStart ? 1 : lerpKeys(FADE_KEYS, f);
  return { ...none, phase: 'egg', driftX: lerpKeys(DRIFT_X_KEYS, f), driftY: -lerpKeys(DRIFT_Y_KEYS, f), markTilt: lerpKeys(MARK_TILT_KEYS, f), opacity: fade };
}

export const switchAt = (win: Windows): number => timeAtRef(SWITCH, win, SEG);
export const appearAt = (win: Windows): number => timeAtRef(7, win, SEG);
