import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 34, outStart: 263, outEnd: 285 };
export const LOCK = 158;
export const NEEDLE = 124;
export const TAU = Math.PI * 2;
export const HUB = .12;
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function ease(f: number, a: number, b: number) {
  const t = clamp((f - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export function meterMode(display: string, sectors: number, selected: number, values: readonly number[]) {
  return display === 'meter' || (display === 'auto' && (sectors !== 4 || selected !== 2 || values.some(v => v !== 55)));
}

// 画面和遮罩一起退出。f276 中线还留有一小段拖尾，下一帧已全部离开。
export function slideAt(f: number) {
  return lerpKeys([[263, 0], [264, 1], [265, 7], [266, 16], [267, 32], [268, 53], [269, 84],
    [270, 125], [271, 183], [272, 263], [273, 387], [274, 590], [275, 841], [276, 967], [277, 1100]], f);
}
// 仅在快速退出时沿运动方向补足字面拖影。按调时后的每帧位移算，静止时保持像素锐度。
export function sweepAt(f: number, step: number, enabled: boolean) {
  if (!enabled || f <= SEG.outStart) return 0;
  const travel = slideAt(f + step / 2) - slideAt(f - step / 2);
  return Math.min(96, travel * .18 * ease(travel, 8, 32));
}
export function openingAt(f: number) {
  return lerpKeys([[6, -.5], [7, -.145], [8, -.015], [9, .073], [10, .143], [12, .259],
    [14, .361], [16, .447], [18, .537], [20, .624], [22, .702], [24, .766], [27, .86],
    [28, .89], [30, .97], [32, 1.026], [35, 1.09], [39, 1.18], [43, 1.3]], f);
}

// 以中心环的中线为半径。八个外框的角度按整圈展开，保留停稳前的两次回摆。
export function wheelAt(f: number) {
  const x = lerpKeys([[7, 464], [20, 476], [30, 484], [42, 487], [104, 487], [110, 481], [115, 461],
    [120, 411], [125, 336], [130, 280], [135, 244], [144, 200], [155, 169], [164, 153], [180, 138], [200, 134]], f);
  const radius = lerpKeys([[7, 215], [15, 146], [20, 120], [25, 107], [30, 97], [35, 90], [42, 83], [50, 77],
    [60, 73], [80, 71.5], [100, 71.5], [110, 72], [115, 74], [120, 80], [125, 88], [130, 95], [135, 99],
    [144, 103], [155, 106], [164, 108], [180, 110], [200, 111]], f);
  const degrees = lerpKeys([[6, -184], [12, -55], [16, 23.5], [20, 82], [24, 123.4], [28, 154], [32, 176.6],
    [36, 195], [40, 210], [44, 223.5], [48, 235.5], [52, 246.3], [56, 255.3], [60, 262.2], [64, 267], [68, 269.7],
    [76, 271.4], [84, 270], [92, 265], [100, 261.8], [104, 261.4], [108, 265.7], [112, 281.2], [116, 313.5],
    [120, 358.5], [124, 399.7], [128, 430.5], [132, 452.3], [136, 467.6], [140, 478.6], [144, 487.3], [148, 493.4],
    [152, 496.4], [LOCK, 497.3]], f);
  return { x, y: 271 + ease(f, 106, 145), radius, angle: (degrees - 495) * Math.PI / 180,
    focus: ease(f, 126, 143), blur: ease(f, 132, 151) };
}

// 局部坐标按内环半径 72 标定，镜头推近时统一缩放。框和内容各自旋转。
export function slotAt(f: number, i: number) {
  const wheel = wheelAt(f);
  // 高亮框先伸出轨道，略早于其余方框转到右侧，锁定时重新对齐。
  const lead = i === 0 ? lerpKeys([[124, 0], [135, 1], [144, .4], [LOCK, 0]], f) : 0;
  const angle = wheel.angle + i * TAU / 8 + .043 * lead;
  const orbit = 166 + (i === 0 ? 4 * wheel.focus + 1.6 * lead : 0);
  // 框面以四分之一圈为周期。逐个展开角度，避免跨越 ±45° 时反转。
  const spin = wheel.angle + Math.PI * 1.25;
  const atRest = [0, -10, -7, -38, 5, -10, 1, -2][i]!;
  const approach = [10, 3, 7, -38, 5, -32, 22, 4][i]!;
  const final = [49, 55, 45, 7, 45, 44, 52, 39][i]!;
  const correction = lerpKeys([[20, [4, 3, 2, 44, 4, 7, 6, 5][i]!], [35, [2, -42, 2, -39, 10, 24, 2, -1][i]!],
    [76, atRest], [115, atRest], [135, approach - 13.8], [144, [32, 28, 33, -13, 34, 30, 33, 26][i]! - 37.3], [164, final - 47.3]], f);
  const tilt = spin + correction * Math.PI / 180;
  return { x: orbit * Math.cos(angle) - 3 * (1 - wheel.focus), y: orbit * Math.sin(angle) - 3 * (1 - wheel.focus),
    tilt, size: 72 + (i ? 0 : 9 * wheel.focus),
    icon: i ? tilt : tilt + .74, focus: i === 0 ? wheel.focus : 0, blur: i === 0 ? 0 : wheel.blur };
}
export function captionAt(f: number, i: number, count: number, second: boolean) {
  const age = f - (second ? 146 : 140) - (second ? 17 : 16) * i / Math.max(1, count - 1);
  const x = lerpKeys([[139, 566], [144, 557], [154, 540], [164, 529], [180, 519], [200, 517]], f);
  const drop = lerpKeys([[0, 43], [1, 19], [2, 3], [3, 0], [5, -1.2], [8, 0]], age);
  return { x, drop, alpha: ease(age, 0, second ? 4 : 2), scale: .94 + .06 * ease(f, 142, 184) };
}

// 量尺从针轴外沿算起，数值为零时保留骨架。编号从 1 开始，角度按屏幕顺时针。
export function dialAt(f: number, count: number, selected: number, values: readonly number[]) {
  const index = Math.max(1, Math.min(count, selected)) - 1;
  const step = TAU / count;
  const grow = ease(f, 1, SEG.inEnd);
  const amount = ease(f, SEG.inEnd, NEEDLE);
  const spin = -Math.PI / 2 - (1 - grow) * Math.PI / 3;
  const rows = Array.from({ length: count }, (_, i) => {
    const angle = spin + i * step;
    const value = values[i]!;
    const radius = HUB + (1 - HUB) * amount * value / 100;
    const x = Math.cos(angle), y = Math.sin(angle);
    return { value, angle, radius, x: 196 * x, y: 199 * y, chosen: i === index };
  });
  return { index, step, grow, rows, pointer: rows[index]!.angle - TAU * (1 - amount) };
}


// 第一个孤立的格子位于右下，背景连成一片后并回遮罩。
export function revealAt(f: number) {
  return { visible: f >= 5.5 && f < 276.5, leading: ease(f, 5.7, 6.8), opening: openingAt(f) };
}

// 外框与图标分别旋转，只校准第一格的默认钻石。变更物品时恢复等比。
export function jewelAt(f: number) {
  const t = ease(f, 124, 155);
  return { width: 1 - .31 * t, height: 1 + .64 * t, x: -2.4 * t, y: -.8 * t };
}
