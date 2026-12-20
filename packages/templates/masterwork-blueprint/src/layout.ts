import { lerpKeys } from '../../_lib/src/ref-track';
import { gridPosition } from '../../_lib/src/nine-grid';

export const SEG = { inStart: 1, inEnd: 56, outStart: 200, outEnd: 263 };
export const REVEAL = 82;

export function ingredient(i: number, keyCell: number, vertical: boolean) {
  const key = i + 1 === keyCell;
  return { ...gridPosition(i, vertical), key, param: key ? 'keyItem' : `cell${i + 1}` };
}

// 第 2、6 格的默认占位物可用原版 HUD 红心替换。选为关键格后始终服从用户选定的材料。
export function usesHeart(slot: number, key: boolean, id: unknown, enabled: boolean) {
  return enabled && !key && (slot === 1 || slot === 5) && id === 'minecraft:red_dye';
}

// 只收紧扩张中段。f82 的小白点、f114 之后的淡出和触发帧仍独立计时。
export function ringInset(f: number) {
  return lerpKeys([[94, 0], [99, 1.2], [104, 3.4], [107, 4.2], [110, 4.1], [112, 3.2], [114, 1.4], [116, 0]], f);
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
    shine: lerpKeys([[89, 0], [92, 0.6], [95, 1], [124, 1], [126, 0.93], [128, 0.75], [130, 0.714], [132, 0.707], [133, 0.704], [134, 0.71], [135, 0.709], [136, 0.706], [140, 0.3], [143, 0]], f),
    // 用模型宽度的千分数插值，窄亮带在整帧处精确落在测量点。
    spread: lerpKeys([[112, 165], [114, 120], [115, 76], [116, 67], [117, 128], [118, 155], [122, 194], [126, 165], [132, 103], [133, 76], [134, 27], [135, 19], [136, 14]], f) / 1000,
    // along 是 (x+y)·0.7071，物品两端在 ±0.71：枪尖 +0.7，尾端 -0.7
    sweep: lerpKeys([[90, 0.7], [94, 0.63], [100, 0.39], [106, 0.11], [112, -0.25], [114, -0.363], [115, -0.399], [116, -0.441], [118, -0.466], [120, -0.494], [124, -0.535], [126, -0.545], [132, -0.558], [136, -0.589]], f),
    rings: frame >= 82 - 1e-6 && frame < 119 - 1e-6,
  };
}
