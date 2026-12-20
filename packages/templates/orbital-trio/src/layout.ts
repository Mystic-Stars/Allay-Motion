// C108，参考片 160。x 取可见箱体的水平中心，尺寸按左箱读帧归一化。
import type { SetupContext } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 1, inEnd: 114, outStart: 208, outEnd: 233 };
export const VIEW = { yaw: 34.29, pitch: 19.43, distance: 4.49, edge: 55.66 };
export const CUES = [17, 62, 110, 220, 226, 231];

export function windows(fps: number, params: SetupContext['params']) {
  return overlayWindows(fps, num(params.inDuration, 114 / 60), num(params.hold, 94 / 60), num(params.outDuration, 26 / 60));
}

// 第一次横移最急的是第 56–57 帧。第二次两箱共用一条位移曲线。
const FIRST_MOVE: Keys = [
  [51, 0], [53, -0.8], [54, -3.6], [55, -10.3], [56, -22.5], [57, -37.1],
  [58, -46.7], [59, -52.5], [60, -55.8], [61, -57.7], [62, -59], [64, -59.7],
];
const SECOND_MOVE: Keys = [
  [98, 0], [99, -0.7], [100, -5.5], [101, -13.9], [102, -21.8], [103, -27.9],
  [104, -32.4], [105, -35.9], [106, -39], [107, -41], [108, -42.5], [109, -43.6],
  [110, -44.2], [111, -44.7], [115, -44.9], [150, -45.1],
];
const CENTERS: readonly Keys[] = [
  [[10, 320.2], [11, 320.5], [12, 321.5], [13, 324], [14, 327], [15, 328.4], [17, 329.4], [19, 330],
    [22, 329], [51, 329], [218, 329], [221, 328.7], [224, 327.7], [226, 325.3], [227, 323.3], [229, 321]],
  [[52, 434.4], [53, 433.5], [54, 431], [55, 424.5], [56, 411.5], [57, 397.5], [58, 388.5],
    [59, 383], [60, 379.5], [61, 377.4], [62, 376.2], [64, 375.5], [99, 375.9], [224, 375.6]],
  [[99, 484.4], [100, 479.5], [101, 470.5], [102, 463.5], [103, 456.5], [104, 453], [105, 449],
    [106, 446.5], [107, 444.5], [108, 443], [109, 442.4], [111, 441], [208, 441], [219, 440.3]],
];

const POPS: readonly Keys[] = [
  // 原片首个微小轮廓出现在清晰帧前的快门内。留出浮点换算余量，帧中心仍为零。
  [[10 + 1e-6, 0], [10.19, 0.016], [11, 0.05], [12, 0.159], [13, 0.437], [14, 0.767], [15, 0.942], [16, 1.018],
    [17, 1.069], [18, 1.106], [19, 1.132], [20, 1.105], [21, 1.026], [22, 1]],
  [[52 + 1e-6, 0], [52.1, 0.029], [53, 0.062], [54, 0.145], [55, 0.309], [56, 0.604], [57, 0.849], [58, 0.974],
    [59, 1.059], [60, 1.11], [61, 1.151], [62, 1.185], [63, 1.207], [64, 1.198],
    [65, 1.162], [66, 1.081], [67, 1.023], [68, 1]],
  [[99 + 1e-6, 0], [99.1, 0.031], [100, 0.058], [101, 0.13], [102, 0.245], [103, 0.484], [104, 0.819],
    [105, 1.021], [106, 1.129], [107, 1.195], [108, 1.221], [109, 1.241], [110, 1.249],
    [111, 1.246], [112, 1.222], [113, 1.128], [114, 1.068]],
];
const SHRINK: Keys = [
  [0, 1], [1, 0.986], [2, 0.969], [3, 0.947], [4, 0.915], [5, 0.866], [6, 0.794],
  [7, 0.676], [8, 0.483], [9, 0.236], [10, 0.088], [11, 0.03], [11.5, 0],
];

export function cratePose(slot: number, frame: number, radius: number) {
  const firstMove = slot === 0 ? lerpKeys(FIRST_MOVE, frame) : 0;
  const secondMove = slot < 2 ? lerpKeys(SECOND_MOVE, frame) : 0;
  const center = lerpKeys(CENTERS[slot]!, frame) + firstMove + secondMove;
  const scale = lerpKeys(POPS[slot]!, frame) * lerpKeys(SHRINK, frame - (218 - 5 * slot));
  // 相机光轴穿过模型中心，投影外框中心相对它向右 1.15、向下 4.3 像素。
  const x = 320 + (center - 320) * radius / 78;
  return { x, y: 180 + 5.15 * scale, scale };
}

// 两侧包角比木桶多伸出一层，按实际投影外沿校正；替换的模型不继承这项补偿。
export function projectedScale(slot: number, scale: number, decorated: boolean) {
  const capped = decorated && slot !== 1;
  return { x: scale * (capped ? 0.97 : 1), y: scale * (capped ? 0.982 : 1) };
}
