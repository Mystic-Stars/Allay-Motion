// C102，参考片 142。位置用 640 × 360 的像素，角度顺时针为正。
import type { RefSegments, Keys } from '../../_lib/src/ref-track';
import { lerpKeys } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { num } from '../../_lib/src/gui-kit';
import type { SetupContext } from '@allay/template-sdk';

export const SEG: RefSegments = { inStart: 1, inEnd: 25, outStart: 174, outEnd: 224 };

export function windows(fps: number, params: SetupContext['params']) {
  return overlayWindows(fps, num(params.inDuration, 25 / 60), num(params.hold, 149 / 60), num(params.outDuration, 51 / 60));
}

// 两把钥匙以同样的速度放大，右边晚五帧。收回时的间隔缩到四帧。
const POP: Keys = [
  [1.5, 0], [2, 0.049], [3, 0.126], [4, 0.309], [5, 0.772], [6, 0.963],
  [7, 1.045], [8, 1.082], [9, 1.097], [10, 1.1], [12, 1.098], [14, 1.093],
  [15, 1.085], [16, 1.073], [17, 1.05], [18, 1.027], [19, 1.015], [20, 1.009], [23, 1],
];
const RETRACT: Keys = [
  [173, 1], [176, 1.006], [177, 1.011], [178, 1.02], [179, 1.037],
  [180, 1.065], [181, 1.08], [182, 1.089], [183, 1.094], [184, 1.099],
  [186, 1.1], [187, 1.099], [188, 1.094], [189, 1.071], [190, 1.014],
  [191, 0.897], [192, 0.545], [193, 0.195], [194, 0.083], [195, 0.03], [195.5, 0],
];

export function keyPose(frame: number, right: boolean, delay: number, gap: number) {
  const phase = frame - (right ? delay : 0);
  const exit = frame - (right ? delay * 0.8 : 0);
  const scale = lerpKeys(POP, phase) * lerpKeys(RETRACT, exit);
  // 横移和上下浮动的周期不同。用相同的局部时钟驱动摆角，避免换时长后两件脱节。
  // 两个模型的投影中心由各自的正面轮廓拟合，排除右下阴影。
  const x = (right ? 388.08 : 264.56) + 9.55 * Math.cos(phase / 30) + (right ? 1 : -1) * (gap - 40) / 6;
  const y = 176.96 - 12 * Math.sin((phase - 1.35) / 20);
  const tilt = -2 * Math.sin((phase - 12) / 30);
  return { x, y, scale, tilt };
}

// 两种金属的实拍偏色方向不同。调色随物品走，交换左右后仍用各自的色调。
export function keyFinish(id: string, enabled: boolean) {
  if (enabled && id === 'minecraft:trial_key') {
    return { brightness: -0.012, contrast: -0.016, hue: -4.8, saturation: -0.059 };
  }
  if (enabled && id === 'minecraft:ominous_trial_key') {
    return { brightness: 0.008, contrast: 0.041, hue: -6.2, saturation: -0.046 };
  }
  return {};
}

export function cueFrames(delay: number) {
  return delay === 0 ? [5, 190] : [5, 190, 190 + 0.8 * delay];
}
