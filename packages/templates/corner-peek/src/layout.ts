// C317 角落探签的轨迹（docs/templates/corner-peek.md）。按参考片的帧号逐帧量（60 fps，125 帧；和第 0 帧做差，按像素的二阶矩
// 求质心、主轴、长短轴；稳住时长轴 509 像素 / 1080）：第 1 帧冒出来，第 7 帧冲到 1.077 倍，第 12 帧回到原大；
// 停留时慢慢长到 1.09 倍（第 101 帧）；第 101–121 帧收成一点。角度不变（长轴偏离竖直 82°，几乎横着）。
import type { ItemPose } from '../../_lib/src/item-track';
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 13, outStart: 101, outEnd: 122 };
/** 稳住时长轴占画高的比例（参考片 509 / 1080） */
export const LENGTH_RATIO = 509 / 1080;
// 物品格原点与不透明部分的中心不同。偏移量必须跟着物品一起收缩。
const X = -34.8;
const Y = -0.75;
/** 长轴偏离竖直 82°、弩头朝左：原版贴图左右翻过来以后再转半圈（−98°） */
const TILT = -98;

const SCALE_KEYS: Keys = [[0.5, 0], [1, 0.031], [2, 0.175], [3, 0.574], [4, 0.896], [5, 1.022], [6, 1.069], [7, 1.077], [8, 1.075], [9, 1.069], [10, 1.043], [11, 1.014], [12, 1.002], [13, 1], [17, 1], [20, 1.004], [24, 1.01], [30, 1.022], [40, 1.031], [50, 1.043], [60, 1.059], [70, 1.067], [80, 1.075], [90, 1.088], [101, 1.09], [103, 1.086], [104, 1.081], [105, 1.071], [106, 1.059], [107, 1.045], [108, 1.028], [109, 1.012], [110, 0.986], [111, 0.955], [112, 0.912], [113, 0.859], [114, 0.79], [115, 0.705], [116, 0.582], [117, 0.389], [118, 0.21], [119, 0.112], [120, 0.067], [121, 0.033], [121.5, 0]];

/** t 时刻的姿态（H 是画高）；overshoot 按参考片入场的 0.077 为 1 倍，只伸缩入场冲过头的那一段 */
export function poseAt(t: number, win: Windows, H: number, overshoot: number): ItemPose {
  if (t <= win.in.start / 2 || t >= win.out.end) return { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };
  const f = refFrameAt(t, win, SEG);
  const k = H / 1080;
  const s = lerpKeys(SCALE_KEYS, f);
  const scale = f < 13 && s > 1 ? 1 + (s - 1) * (overshoot / 0.077) : s;
  return { x: X * k * scale, y: Y * k * scale, scale, tilt: TILT, width: 1 };
}

export const appearAt = (win: Windows): number => timeAtRef(SEG.inStart, win, SEG);

// 第 122 帧只有中心 2×2 的残留覆盖。主体收完后，用同一件物品的缩小投影淡到透明。
export function exposureAt(t: number, win: Windows, height: number, overshoot: number) {
  const pose = poseAt(t, win, height, overshoot);
  // 退出拉长时一帧对应的参考帧间隔很小。仍要给实际输出的最后半帧留空。
  if (t >= (win.out.end + win.duration) / 2) return { ...pose, scale: 0, opacity: 0 };
  const f = refFrameAt(t, win, SEG);
  const tail = Math.max(0, Math.min(1, 122.35 - f));
  if (f <= 121 || tail === 0) return { ...pose, opacity: pose.scale > 0 ? 1 : 0 };
  const scale = lerpKeys([[121, 0.033], [122, 0.013], [122.35, 0]], f);
  return { ...pose, scale, x: X * height / 1080 * scale, y: Y * height / 1080 * scale, opacity: tail };
}
