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
  const age = f + 18;
  const out = f >= DEF.seg.outStart;
  const iris = out ? DEF.irisOut : DEF.irisIn;
  const radius = lerpKeys(iris.keys, f);
  const x = out ? lerpKeys([[318, iris.cx], [320, 951], [336, 952], [340, 958], [346, 951]], age)
    : lerpKeys([[18, 978], [28, 980], [42, iris.cx]], age);
  const y = out ? lerpKeys([[318, iris.cy], [320, 583.5], [336, 585], [342, 590], [346, 585]], age)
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
  const age = f - 8 - index * 1.84;
  return {
    visible: age >= -1e-7,
    dx: lerpKeys([[0, .57], [2, .65], [5, .8], [8, .9], [11, .978], [16, 1.04], [23, 1], [32, .994], [42, 1]], age),
    dy: lerpKeys([[0, -52], [1, -32], [2, -14], [4, 7], [6, 20], [8, 25], [10, 23], [14, 10], [18, 0], [22, -4], [26, -3], [35, .4], [46, 0]], age),
    tilt: lerpKeys([[0, -.16], [7, -.04], [14, .035], [24, 0]], age),
  };
}

export function contentAt(f: number, index: number) {
  return appearScale(DEF, index, f + 1e-8);
}
