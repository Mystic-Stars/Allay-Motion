import { lerpKeys, refFrameAt, type Keys } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';
import { appearScale } from '../../_lib/src/brick-list';
import { DEF } from './layout';

// 直边拟合得到格阵的变焦。收圈时标题在圆外仍可见，另按字框宽度取样。
const zoom: Keys = [
  [18, .67], [24, .77], [28, .822], [30, .838], [35, .88], [42, .914], [50, .947],
  [60, .967], [75, .988], [90, 1], [120, 1], [150, 1.01], [210, 1.031], [270, 1.052],
  [300, 1.058], [318, 1.062], [321, 1.058], [327, 1.033], [332, .981], [335, .926],
  [338, .842], [340, .754], [343, .57], [347, .1],
];
const heading: Keys = [
  [306, 1], [309, 1.012], [312, 1.043], [315, 1.124], [318, 1.157], [321, 1.155],
  [324, 1.145], [328, 1.098], [330, 1.064], [332, 1.014], [334, .947], [336, .847],
  [338, .693], [340, .494], [341, .326], [342, .174], [343, 0],
];

export function boardAt(t: number, win: Windows, fps: number) {
  const f = refFrameAt(t, win, DEF.seg);
  const age = f;
  const out = f >= DEF.seg.outStart;
  const iris = out ? DEF.irisOut : DEF.irisIn;
  const radius = lerpKeys(iris.keys, f);
  const x = out ? lerpKeys([[320, iris.cx], [336, 952], [340, 958], [346, 951]], age)
    : lerpKeys([[18, 978], [28, 980], [42, iris.cx]], age);
  const y = out ? lerpKeys([[320, iris.cy], [336, 585], [342, 590], [346, 585]], age)
    : lerpKeys([[18, 1170], [19, 1224], [32, 1224], [33, iris.cy]], age);
  return {
    f, x, y, radius,
    visible: radius > .001 && Math.min(t, win.duration - t) * fps > .5,
    zoom: lerpKeys(zoom, age),
    heading: lerpKeys(heading, age),
    saturation: lerpKeys([[22, 0], [34, .18], [48, .52], [66, 1]], age),
    slide: lerpKeys([[36, 64], [50, 25], [60, 15], [80, 7], [100, 2], [115, 0]], age),
  };
}

export function letterAt(f: number, index: number) {
  const age = f - 25 - index * 1.87;
  return {
    visible: age >= -1e-7,
    dx: lerpKeys([[0, .57], [2, .65], [5, .8], [8, .9], [11, .978], [16, 1.04], [23, 1], [32, .994], [42, 1]], age),
    dy: lerpKeys([[0, -77], [1, -54], [2, -34], [4, -4], [6, 14], [9, 25], [11, 23], [15, 12], [18, 4], [22, -2.2], [28, -2], [34, .5], [46, 0]], age),
    tilt: lerpKeys([[0, -.16], [7, -.04], [14, .035], [24, 0]], age),
  };
}

// 每个实体最先露出的像素比原先按最终形态判定的弹出时刻早 0–6 帧。
const lead = [6, 1, 1, 6, 0, 2, 1, 2, 5, 5];
export function contentAt(f: number, index: number) {
  return appearScale(DEF, index, f + (lead[index] ?? 0) + 1e-8);
}

export function captionCount(f: number, count: number) {
  if (f < 30 - 1e-7) return 0;
  const shown = lerpKeys([[30, 4], [32, 7], [34, 10], [38, 16], [41, 20], [45, 23], [49, 25], [51, 26], [56, 27]], f);
  return Math.min(count, Math.floor(count * shown / 27 + 1e-6));
}
