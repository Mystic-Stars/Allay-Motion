// 第 0 和 225 帧都计入总帧数。阶段以原片帧序号计，停留和尾部空场随对应时长伸缩。
import type { Windows } from '../../_lib/src/timing';

export const HEIGHT_RATIO = 750.4 / 1080;
export const IN = 28 / 60;
export const HOLD = 152 / 60;
export const OUT = 45 / 60;
export const PEAK = 0.0997;
const EXPAND = [0, 0.009, 0.051, 0.131, 0.32, 0.747, 0.964, 1.046, 1.084, 1.0977,
  1.09955, 1.099, 1.0979, 1.0953, 1.0913, 1.0836, 1.0682, 1.0386, 1.0201, 1.0109,
  1.006, 1.0032, 1.0012, 1.0005, 1];
const CONTRACT = [1, 1.0005, 1.0019, 1.0036, 1.0073, 1.0136, 1.0262, 1.0529, 1.0761,
  1.087, 1.0927, 1.0962, 1.0983, 1.0995, 1.0997, 1.0935, 1.069, 1.014, 0.895,
  0.515, 0.2, 0.085, 0.031, 0];

// 以室内墙角和楼梯追踪实体中心，排除右下方的软影。每十帧一组，单位为对拍像素。
const X = [322.1, 322.1, 321.81, 321.35, 320.75, 319.95, 319.15, 318.47, 317.9,
  317.54, 317.4, 317.55, 317.93, 318.52, 319.21, 320, 320.73, 321.37, 321.85, 322.06, 322.2];
const Y = [175.6, 174.2, 173.03, 172.16, 172, 172.56, 173.7, 175.12, 176.54,
  177.56, 177.91, 177.58, 176.57, 175.11, 173.68, 172.49, 171.89, 171.99, 172.81, 174.07, 175.5];

function sample(values: readonly number[], f: number) {
  const i = Math.floor(f);
  if (i < 0) return values[0]!;
  if (i >= values.length - 1) return values[values.length - 1]!;
  return values[i]! + (values[i + 1]! - values[i]!) * (f - i);
}

// 急速放大和缩回时，折线在整帧处的斜率突变会使前后半次曝光不对称。
// 同向斜率取调和均值，峰值处切线归零。保留每个整帧值和空场边界。
function sampleScale(values: readonly number[], f: number) {
  const i = Math.floor(f);
  if (i < 0 || i >= values.length - 1) return sample(values, f);
  const tangent = (j: number) => {
    if (j <= 0 || j >= values.length - 1) return 0;
    const left = values[j]! - values[j - 1]!;
    const right = values[j + 1]! - values[j]!;
    return left * right > 0 ? 2 * left * right / (left + right) : 0;
  };
  const t = f - i;
  const u = 1 - t;
  return values[i]! * u * u * (1 + 2 * t) + values[i + 1]! * t * t * (1 + 2 * u)
    + t * u * (u * tangent(i) - t * tangent(i + 1));
}

export function refFrame(t: number, win: Windows): number {
  if (t <= win.in.end) return 28 * t / win.in.end;
  if (t < win.out.start) return 28 + 152 * (t - win.in.end) / (win.out.start - win.in.end);
  return 180 + 45 * (t - win.out.start) / (win.duration - win.out.start);
}

export function popScale(t: number, win: Windows, overshoot: number): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const f = refFrame(t, win);
  if (f <= 5.5 || f >= 199.5) return 0;
  if (f < 6) return (f - 5.5) * 0.018;
  if (f > 199) return (199.5 - f) * 0.062;
  const k = f < 177 ? sampleScale(EXPAND, f - 5) : sampleScale(CONTRACT, f - 177);
  return k > 1 ? 1 + (k - 1) * overshoot / PEAK : k;
}

export function driftOffset(t: number, win: Windows, amount: number) {
  if (amount === 0) return { x: 0, y: 15 };
  const phase = refFrame(t, win) / 10;
  return {
    x: 3 * (sample(X, phase) - 320) * amount,
    y: 15 + 3 * (175 - sample(Y, phase)) * amount,
  };
}

export function popStart(win: Windows) {
  return win.in.end * 5 / 28;
}
