import { lerpKeys } from '../../_lib/src/ref-track';
import { gridPosition } from '../../_lib/src/nine-grid';

export const SEG = { inStart: 1, inEnd: 56, outStart: 200, outEnd: 263 };
export const REVEAL = 82;

export function ingredient(i: number, keyCell: number, vertical: boolean) {
  const key = i + 1 === keyCell;
  return { ...gridPosition(i, vertical), key, param: key ? 'keyItem' : `cell${i + 1}` };
}

export function cornerFlash(f: number) {
  // 最后一段插值在端点可能舍入成负数，光强不能小于零。
  return Math.max(0, lerpKeys([[46, 0], [48, 0.32], [50, 1], [53, 0.94], [70, 0.58], [82, 0.127], [84, 0.106], [92, 0.022], [98, 0]], f));
}

export function resultAt(f: number, frame: number) {
  const revealed = frame >= REVEAL - 1e-6;
  const length = lerpKeys([
    [82, 79], [88, 80], [92, 95], [96, 126], [100, 145], [106, 161], [112, 170], [124, 177],
    [136, 176], [150, 170], [158, 159], [166, 141], [172, 118], [178, 98], [186, 90], [200, 87],
  ], f);
  return {
    revealed,
    scale: length / 87,
    // 成品放大时略向右上方抬起。白环另有圆心，扩张时下缘贴近槽底。
    lift: lerpKeys([[82, 0], [92, 2], [112, 4], [150, 4], [186, 0]], f),
    shift: lerpKeys([[92, 0], [116, 2], [124, 4], [136, 2], [186, 0]], f),
    ringLift: lerpKeys([[82, 4], [94, 5], [112, 7], [114, 6.3], [115, 7.4], [118, 9]], f),
    angle: lerpKeys([[82, 0], [92, 4], [98, 14], [106, 21], [114, 25], [130, 26], [150, 24], [162, 19], [174, 10], [188, 2], [200, 0]], f) * Math.PI / 180,
    // 第 106 帧越过中段，第 120–126 帧在尾端放慢。末梢先收成小亮点再熄灭。
    shine: lerpKeys([[89, 0], [92, 0.6], [95, 1], [124, 1], [126, 0.93], [128, 0.75], [130, 0.714], [132, 0.707], [133, 0.704], [134, 0.715], [135, 0.718], [136, 0.713], [140, 0.3], [143, 0]], f),
    spread: lerpKeys([[112, 0.165], [114, 0.12], [115, 0.076], [116, 0.067], [117, 0.128], [118, 0.155], [122, 0.194], [126, 0.165], [132, 0.103], [133, 0.076], [134, 0.035], [136, 0.019]], f),
    // along 是 (x+y)·0.7071，物品两端在 ±0.71：枪尖 +0.7，尾端 -0.7
    sweep: lerpKeys([[90, 0.7], [94, 0.63], [100, 0.39], [106, 0.11], [112, -0.25], [116, -0.441], [118, -0.466], [120, -0.494], [124, -0.535], [126, -0.545], [132, -0.558], [136, -0.589]], f),
    rings: frame >= 82 - 1e-6 && frame < 119 - 1e-6,
  };
}
