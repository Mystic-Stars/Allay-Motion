// C106，参考片 151。坐标为 640 × 360 的物品模型中心。
import type { SetupContext } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';

export const SEG: RefSegments = { inStart: 0.5, inEnd: 17, outStart: 95, outEnd: 111.5 };

export function windows(fps: number, params: SetupContext['params']) {
  // 第 1 和 111 帧都有小轮廓，首尾各让半帧给快门。
  return overlayWindows(fps * 2, num(params.inDuration, 17 / 60), num(params.hold, 1.3), num(params.outDuration, 17 / 60));
}

const POP: Keys = [
  [0.5, 0], [1, 0.221], [2, 0.518], [3, 0.82], [4, 1.039], [5, 1.102],
  [6, 1.078], [7, 1.04], [8, 1.01], [9, 1], [95, 1], [96, 1.017], [97, 1.042],
  [98, 1.077], [99, 1.1], [100, 1.094], [101, 0.935], [102, 0.664],
  [103, 0.35], [104, 0.087], [104.5, 0],
];

export function delayAt(slot: number, diagonal: boolean) {
  if (diagonal && slot === 3) return 0;
  if (diagonal && slot === 1) return 5;
  return [0, 3, 5, 8][slot] ?? 0;
}

export function armorPose(slot: number, frame: number, pitch: number, diagonal: boolean) {
  const local = frame - delayAt(slot, diagonal);
  const x = 316.5 + (slot % 2 ? 48.4 : -48.4) * pitch / 52;
  const y = 174.25 + (slot < 2 ? -45.45 : 45.45) * pitch / 52;
  const scale = frame <= SEG.inStart || frame >= SEG.outEnd ? 0 : lerpKeys(POP, local);
  return { x, y, scale, local };
}

// 两道斜向紫光。横向窄峰和斜向宽峰分别按模型局部格距计相位。
const NARROW: Keys = [
  [-32, -31], [-12, -48], [0, -52], [6, -42], [12, -14], [20, -7],
  [30, 4], [39, 20], [45, 44], [49, 60], [51, 58], [54, 38], [60, -2],
  [66, -14], [81, -13], [88, 11], [97, -3], [109, -18], [124, -34],
];
const BROAD: Keys = [
  [-5, 140], [0, 159], [9, 122], [16, 93], [25, 112], [33, 117], [39, 139],
  [42, 160], [45, 190], [48, 200], [51, 190], [54, 165], [57, 130], [60, 114],
  [65, 116], [72, 96], [78, 100], [84, 112], [90, 88], [97, 84], [109, 78],
];

export function glintAt(local: number, x: number, y: number) {
  const cross = lerpKeys(NARROW, local - 6.27 * x + 1.04 * y);
  const sweep = lerpKeys(BROAD, local + 1.34 * x + 1.79 * y);
  return Math.max(0, Math.min(1, (cross + sweep) / 255));
}

// 原片停留段内 24 对相邻帧的光照相同。按这对帧的中点取光，模型缩放仍逐子帧求值。
const REPEATS = new Set([19, 22, 31, 34, 37, 40, 43, 45, 48, 51, 54, 57, 63, 66, 69, 72, 75, 78, 81, 84, 86, 89, 92, 95]);

export function lightFrame(frame: number) {
  const f = Math.round(frame);
  if (f < 17 || f > 95) return frame;
  return REPEATS.has(f) ? f - 0.5 : REPEATS.has(f + 1) ? f + 0.5 : f;
}

// 从原版装备格心的实拍亮度与参考色差拟合 sRGB 增量，不把暗纹当线性光冲白。
export function writeGleam(data: Uint8Array, local: number) {
  for (let y = 0; y <= 16; y++) for (let x = 0; x <= 16; x++) {
    const s = glintAt(local, x - 8, y - 8);
    const i = 4 * (y * 17 + x);
    data[i] = Math.round(255 * Math.max(0, 0.25 * s + 0.13 * s * s - 0.022));
    data[i + 1] = Math.round(255 * Math.max(0, 0.105 * s * s - 0.004));
    data[i + 2] = Math.round(255 * Math.max(0, 0.94 * s - 0.095));
    data[i + 3] = 255;
  }
}
