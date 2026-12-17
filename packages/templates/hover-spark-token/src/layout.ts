// C181 悬点拾光的轨迹（docs/templates/hover-spark-token.md）。按参考片的帧号逐帧量（60 fps，380 帧；和第 0 帧做差，
// 按像素的二阶矩求质心、主轴、长短轴）：第 12 帧从一点长出来，第 44 帧冲到 1.054 倍，第 80 帧回到原大；
// 角度一直偏右约 38°；整段上下浮动 ±20 像素（约 102 帧一个来回，第 48、152、256 帧在最高处）；
// 第 160–192 帧一道白光从下端扫到上端；第 324–362 帧缩成一点。
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { ItemPose } from '../../_lib/src/item-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 11, inEnd: 80, outStart: 324, outEnd: 362 };
/** 稳住时长轴占画高的比例（参考片 820 / 1080） */
export const LENGTH_RATIO = 820 / 1080;
/** 浮动：中心（设计单位，+y 向上）、振幅、周期（帧）、最低点所在的帧 */
const BOB_CENTER = 34;
const BOB_AMP = 20;
const BOB_PERIOD = 102;
const BOB_LOW = 104;
const X = -52;
const TILT = 38.3;

const SCALE_KEYS: Keys = [[11, 0], [12, 0.049], [16, 0.116], [20, 0.246], [24, 0.584], [28, 0.854], [32, 0.956], [36, 1.009], [40, 1.039], [44, 1.054], [48, 1.052], [52, 1.033], [56, 1.021], [60, 1.017], [64, 1.015], [72, 1.011], [80, 1], [324, 1], [328, 0.996], [332, 0.979], [336, 0.95], [340, 0.916], [344, 0.87], [348, 0.788], [352, 0.674], [356, 0.515], [360, 0.217], [362, 0]];
/** 高光带（帧号，沿长轴的位置 −1 下端 … 1 上端） */
const SHEEN_FROM = 160;
const SHEEN_TO = 192;

/** t 时刻的姿态（H 是画高：参考片按 1080 量，按画高等比换算）；overshoot 按参考片的 0.054 为 1 倍 */
export function poseAt(t: number, win: Windows, H: number, overshoot: number, bob: number): ItemPose {
  if (t <= win.in.start || t >= win.out.end) return { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };
  const f = refFrameAt(t, win, SEG);
  const k = H / 1080;
  const s = lerpKeys(SCALE_KEYS, f);
  const sheen = f >= SHEEN_FROM && f <= SHEEN_TO ? -1.3 + (2.6 * (f - SHEEN_FROM)) / (SHEEN_TO - SHEEN_FROM) : undefined;
  return {
    x: X * k,
    y: (BOB_CENTER - BOB_AMP * bob * Math.cos((2 * Math.PI * (f - BOB_LOW)) / BOB_PERIOD)) * k,
    scale: s > 1 ? 1 + (s - 1) * (overshoot / 0.054) : s,
    tilt: TILT,
    width: 1,
    ...(sheen === undefined ? {} : { sheen }),
  };
}

export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart, win, SEG);
