// C101 掌心拾获的纯函数：弹出、回弹、漂移、胀回、收成一点（docs/templates/pocket-find.md）。
// 全部按参考片的帧号逐帧量（60 fps；和第 0 帧做差求包围盒，稳住时宽 920、高 760 像素 / 1920 × 1080）：
// 第 6–14 帧从一点长到 1.096 倍，保持到第 19 帧，第 28 帧回到原大；停留时整体慢慢往左下漂一点再回来；
// 第 180–187 帧胀回 1.096 倍，保持到第 192 帧，第 193–200 帧收成一点。三段各自按比例换算成这一次的时刻。
import type { Windows } from '../../_lib/src/timing';

/** 参考片三段的分界（帧号）：第 28 帧稳住、第 180 帧开始胀、第 200 帧收完 */
const REF_IN_START = 1;
const REF_IN_END = 28;
const REF_OUT_START = 180;
const REF_OUT_END = 200;

/** 稳住时物体包围盒的高占画高的比例（参考片 760 / 1080） */
export const HEIGHT_RATIO = 760 / 1080;
/** 包围盒中心相对画面中心的偏移（设计单位，+y 向上；参考片中心在 (964, 516)） */
export const CENTER_OFFSET: readonly [number, number] = [4, 24];

/** 缩放（参考片帧号，倍数） */
const SCALE_KEYS: readonly (readonly [number, number])[] = [
  [5.5, 0],
  [6, 0.009],
  [7, 0.052],
  [8, 0.139],
  [9, 0.357],
  [10, 0.79],
  [11, 0.965],
  [12, 1.043],
  [13, 1.078],
  [14, 1.096],
  [19, 1.096],
  [20, 1.078],
  [21, 1.061],
  [22, 1.043],
  [23, 1.017],
  [24, 1.009],
  [28, 1],
  [180, 1],
  [181, 1.009],
  [183, 1.026],
  [184, 1.061],
  [185, 1.078],
  [186, 1.087],
  [187, 1.096],
  [192, 1.096],
  [193, 1.061],
  [194, 1.009],
  [195, 0.904],
  [196, 0.591],
  [197, 0.217],
  [198, 0.087],
  [199, 0.035],
  [200, 0],
];

/** 漂移：参考片第 40–185 帧整体往左下漂再回来，第 110 帧前后最远（左 8、下 20 像素 / 1080） */
const DRIFT_FROM = 40;
const DRIFT_TO = 185;
const DRIFT: readonly [number, number] = [-8, -20];

function lerpKeys(keys: readonly (readonly [number, number])[], x: number): number {
  if (x <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1) {
      const [x0, y0] = keys[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1]![1];
}

/** 这一刻对应参考片的帧号（三段各自线性换算） */
export function refFrame(t: number, win: Windows): number {
  if (t <= win.in.end) return REF_IN_START + ((t - win.in.start) / (win.in.end - win.in.start)) * (REF_IN_END - REF_IN_START);
  if (t <= win.out.start) {
    const hl = win.out.start - win.in.end;
    return hl > 0 ? REF_IN_END + ((t - win.in.end) / hl) * (REF_OUT_START - REF_IN_END) : REF_IN_END;
  }
  return REF_OUT_START + ((t - win.out.start) / (win.out.end - win.out.start)) * (REF_OUT_END - REF_OUT_START);
}

/** 参考片的帧号换成这一次的时刻（refFrame 的反函数） */
export function fromRef(f: number, win: Windows): number {
  if (f <= REF_IN_END) return win.in.start + ((f - REF_IN_START) / (REF_IN_END - REF_IN_START)) * (win.in.end - win.in.start);
  if (f <= REF_OUT_START) return win.in.end + ((f - REF_IN_END) / (REF_OUT_START - REF_IN_END)) * (win.out.start - win.in.end);
  return win.out.start + ((f - REF_OUT_START) / (REF_OUT_END - REF_OUT_START)) * (win.out.end - win.out.start);
}

/** t 时刻的缩放（0 = 不见；1 = 原大）。overshoot 按参考片的 0.096 为 1 倍缩放冲过头的部分 */
export function popScale(t: number, win: Windows, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const s = lerpKeys(SCALE_KEYS, refFrame(t, win));
  // 冲过头的部分按 overshoot / 0.096 伸缩（默认 0.096 时就是参考片）
  return s > 1 ? 1 + (s - 1) * (overshoot / 0.096) : s;
}

/** 漂移（设计单位，+y 向上）：一段半个正弦，amount 0–1 */
export function driftOffset(t: number, win: Windows, amount: number): { x: number; y: number } {
  const f = refFrame(t, win);
  if (amount <= 0 || f <= DRIFT_FROM || f >= DRIFT_TO) return { x: 0, y: 0 };
  const k = Math.sin((Math.PI * (f - DRIFT_FROM)) / (DRIFT_TO - DRIFT_FROM)) * amount;
  return { x: DRIFT[0] * k, y: DRIFT[1] * k };
}

/** 弹出开始的时刻（音效挂在这里） */
export const popStart = (win: Windows): number => fromRef(5.5, win);
