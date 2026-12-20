import type { ParamValues } from '@allay/template-sdk';
import { num, rgbOf } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys, type RefSegments } from '../../_lib/src/ref-track';

// 原片含 f0 和 f299。引擎也渲染终点，末帧留空，退出窗到 f298 为止。
// 同步把清单的退出时长设为 53/60 秒，保持 f246 后仍是每秒 60 个参考帧。
export const SEG: RefSegments = { inStart: 1, inEnd: 60, outStart: 246, outEnd: 298 };
export const CUES = [
  { at: 12, sound: 'openSound', volume: 'openVolume' },
  { at: 81, sound: 'sound', volume: 'volume' },
  { at: 90, sound: 'scrollSound', volume: 'scrollVolume' },
  { at: 178, sound: 'joinSound', volume: 'joinVolume' },
  { at: 285, sound: 'exitSound', volume: 'exitVolume' },
] as const;

export const COUNTER_FRAMES = [84, 89, 95, 100, 105, 110, 115, 121, 126, 131, 136, 142, 147] as const;
export const ROW_PITCH = 61.1;
export const FACE_SIZE = 45.4;
export const SLOT_PITCH = 60.9;
export const WINDOW_HEIGHT = 61.1;
export const WINDOW_Y = 157.9;

// 圆弧顶点和曲率分别来自中轴和两侧的棋盘边界。半径随揭幕逐渐增大。
const ARC_TOP: Keys = [
  [3, 365], [4, 357.5], [5, 348.1], [6, 336.1], [7, 318.75], [8, 294.75], [9, 263.35],
  [10, 224.55], [11, 185.25], [12, 145.65], [13, 114.85], [14, 87.55], [15, 62.6], [16, 41.15],
  [17, 22.75], [18, 6.85], [19, -10.6], [20, -24], [21, -37], [22, -49], [23, -61],
];
const ARC_X: Keys = [[4, 313.5], [6, 312], [7, 309.5], [8, 308], [9, 313], [11, 309], [14, 307]];
const RADIUS: Keys = [[4, 825], [5, 655], [6, 600], [7, 606], [8, 543], [9, 551], [10, 618],
  [12, 727], [15, 867], [18, 947], [23, 999]];

// f282–292 以原片的边界中心和拖影宽度分别拟合位移、速度。相邻帧用三次 Hermite
// 插值，使同一帧快门前后的速度连续，避免加速段的水平虚影整体偏右。
const EXIT_X = [0, 13.35, 52.15, 132.35, 247.5, 360.25, 448.15, 512.6, 559.8, 593.75, 618.1, 635.5, 650];
const EXIT_SPEED = [0, 31, 65, 106, 119, 101, 74, 55, 39, 29, 21, 15, 12];

export function departure(f: number) {
  if (f <= 281) return 0;
  if (f >= 293) return 650;
  const i = Math.floor(f) - 281;
  const t = f - 281 - i;
  const span = EXIT_X[i + 1]! - EXIT_X[i]!;
  const tangent = (1 - t) * EXIT_SPEED[i]! - t * EXIT_SPEED[i + 1]!;
  return EXIT_X[i]! + span * t * t * (3 - 2 * t) + tangent * t * (1 - t);
}

// 四角标记随全屏轻微推拉。中框在镜头停下时还有第二次独立放大。
const LEFT_BRACKET: Keys = [
  [4, 68], [10, 61.2], [13, 59.55], [16, 58.45], [20, 57.47], [26, 56.6],
  [32, 56.05], [40, 55.6], [51, 55.48], [64, 55.53], [74, 56.16], [80, 57],
  [86, 58.35], [92, 59.67], [101, 60.85], [110, 61.57], [119, 62.08], [128, 62.48],
  [145, 62.82], [164, 63.09], [181, 63.16],
];
const PANEL_LEFT: Keys = [
  [131, 81.8], [132, 81.25], [133, 79.7], [134, 76.7], [135, 72], [136, 66.6],
  [137, 61.6], [138, 57.5], [139, 54], [140, 51.55], [141, 49.4], [143, 46.25],
  [145, 43.75], [147, 42.25], [149, 40.9], [152, 39.85], [155, 39.5], [185, 39.6],
  [247, 39.6], [254, 40.15], [258, 40.65], [262, 41.85], [265, 43.4], [269, 45.9],
  [272, 49.2], [274, 51.8], [276, 55.55], [278, 60.8], [279, 64.45], [280, 68.7],
  [281, 73], [282, 77.7], [283, 81.15], [284, 82.2],
];

// 吊牌的左边和底边跟随链条下垂，停稳后仍有不到 6 像素的侧摆。
const SIGN_X: Keys = [
  [28, 230], [31, 228.6], [34, 226.5], [38, 224.55], [43, 222.45], [49, 221.35],
  [57, 220.5], [78, 219.65], [94, 220.5], [120, 220.95], [144, 221.85], [164, 222.8],
  [190, 224.35], [213, 225.45], [236, 225.9], [261, 225.45], [284, 224.8],
];
const SIGN_WIDTH: Keys = [[28, 172], [31, 178.5], [34, 182.5], [39, 186.4], [43, 188.4], [48, 190], [54, 190.9]];
const SIGN_BOTTOM: Keys = [
  [28, -2.5], [29, 3.2], [31, 13.8], [33, 23.33], [35, 32.16], [37, 39.89], [39, 46.33],
  [41, 51.63], [43, 55.9], [45, 59.23], [47, 61.62], [50, 64], [53, 65.33], [56, 65.95],
  [61, 65.9], [74, 66.1], [83, 66.95], [92, 67.8], [110, 68.65], [128, 69],
  [170, 69.15], [238, 69.5],
];

// 滑块左侧暗线、行间空隙和吊牌数字是三条不同的轨迹，不能由同一个比例驱动。
const GRIP_LEFT: Keys = [
  [81, 215], [82, 230.1], [83, 244], [84, 256.8], [85, 268.3], [86, 279.15],
  [87, 289.1], [88, 298.2], [90, 314.2], [92, 328], [94, 339.3], [96, 349.1],
  [98, 357.2], [100, 364.2], [102, 370.1], [105, 377.2], [108, 383], [111, 387.2],
  [115, 391.8], [119, 394.9], [123, 397], [128, 399], [132, 400], [138, 401],
  [145, 401.7], [158, 402.1], [170, 402.45],
];
const POINTER_X: Keys = [
  [8, 393], [10, 377], [12, 364], [15, 345], [18, 329.5], [21, 315], [24, 303],
  [28, 289], [31, 281], [34, 274], [37, 268], [40, 263], [46, 255], [52, 249],
  [58, 245], [64, 242], [70, 240], [76, 239], [81, 238],
];
const GRAB_OFFSET: Keys = [[81, 23], [90, 21.8], [110, 20], [152, 19.6]];
const POINTER_Y: Keys = [
  [8, 356], [10, 346], [12, 337.5], [15, 326], [18, 317], [21, 308], [24, 300],
  [28, 291.5], [34, 282], [40, 275], [46, 270], [52, 266], [58, 263],
  [67, 261], [73, 259], [81, 258], [93, 256.5], [112, 255], [152, 254.3],
];
// 以行距为单位，向下为正。每跨过一次接缝，上一行从下边缘滚出。
const SCROLL: Keys = [
  [80, 0], [81, .037], [82, .31], [83, .645], [84, .98], [85, 1.298],
  [86, 1.591], [87, 1.884], [88, 2.124], [89, 2.369], [90, 2.604], [91, 2.831],
  [92, 3.06], [93, 3.249], [94, 3.436], [95, 3.61], [96, 3.78], [97, 3.96],
  [98, 4.13], [99, 4.27], [100, 4.399], [102, 4.639], [104, 4.845],
  [106, 5.018], [108, 5.177], [110, 5.31], [112, 5.425], [114, 5.53],
  [116, 5.619], [118, 5.694], [120, 5.754], [123, 5.825], [126, 5.88],
  [130, 5.934], [134, 5.968], [140, 5.993], [146, 6],
];
// 新头像从旧头像正中弹入，第一次回缩时仍能看见下面一圈旧皮肤。
const JOIN_WIDTH: Keys = [
  [166, 0], [167, 2.8], [168, 5], [169, 8.4], [170, 13.6], [171, 22],
  [172, 35.7], [173, 44.9], [174, 52], [175, 57.6], [176, 60.3], [177, 62],
  [178, 61], [179, 58.4], [180, 55.2], [181, 51.4], [182, 48.3], [183, 45.1],
  [184, 42.8], [186, 39.8], [187, 39.2], [189, 40.5], [191, 42.6],
  [193, 44.9], [195, 46.15], [197, 46.6], [200, 46], [205, 45.2], [212, FACE_SIZE],
];

const FIELD: Keys = [
  [79, 0x7d7d7d], [81, 0x7a8183], [84, 0x717589], [86, 0x6f6d8d],
  [91, 0x835d94], [93, 0x935899], [94, 0x995396], [98, 0x9f4a75],
  [101, 0xa54652], [106, 0xab8f52], [108, 0xacae54], [109, 0xa4b453],
  [115, 0x5fb954], [116, 0x59ba59], [120, 0x5ab485], [123, 0x5ab2a6], [124, 0x5aa2a6],
];
const DIGITS: Keys = [
  [80, 0xffffff], [83, 0xe0ebfd], [87, 0xcbc0fa], [90, 0xd8a6fc],
  [94, 0xf582f4], [97, 0xf669c3], [101, 0xf44d61], [102, 0xf3605b],
  [108, 0xfefe67], [115, 0x83ff6e], [116, 0x76ff71], [123, 0x7cfffa], [129, 0x80f8fd],
];

// 原片给的是显示色，先按 sRGB 通道插值，再由 GUI 组件转成线性颜色。
function colorAt(keys: Keys, f: number): number {
  if (f <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [end, b] = keys[i]!;
    if (f > end) continue;
    const [start, a] = keys[i - 1]!;
    const t = (f - start) / (end - start);
    const blend = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
    return (blend(16) << 16) | (blend(8) << 8) | blend(0);
  }
  return keys[keys.length - 1]![1];
}

export function selection(params: Readonly<ParamValues>) {
  const count = Math.min(14, Math.max(2, Math.round(num(params.count, 14))));
  const selected = Math.min(count, Math.max(1, Math.round(num(params.selected, 14))));
  return {
    count, selected,
    rows: Math.min(7, selected),
    fraction: (selected - 1) / (count - 1),
    field: rgbOf(params.teamColor, '#5AA2A6'),
  };
}

export function pose(f: number, target: ReturnType<typeof selection>, approach = f, centerFrame = f) {
  const zoom = (320 - lerpKeys(LEFT_BRACKET, f)) / (320 - 63.16);
  const panelLeft = f < 131 ? 320 - 237.75 * zoom : lerpKeys(PANEL_LEFT, f);
  const initialGrip = 320 - 103.1 * zoom;
  // 实拍 f82 快门内横跨约 7 px，原片仍能分清六条纹。只对拖动控件锁定帧中心，
  // 卷动、调色、放大和全屏横移继续使用连续子帧。
  const dragging = centerFrame >= 81 - 1e-7;
  const drag = dragging ? lerpKeys(GRIP_LEFT, centerFrame) : initialGrip;
  const grip = initialGrip + target.fraction * (drag - initialGrip);
  const pointerX = dragging ? grip + lerpKeys(GRAB_OFFSET, centerFrame) : lerpKeys(POINTER_X, approach);
  // 同一快门内始终显示一组数字和名称，避免相邻两队的文字重影。
  const ticks = COUNTER_FRAMES.filter(frame => centerFrame + 1e-7 >= frame).length;
  const counter = 1 + Math.floor(ticks * (target.selected - 1) / COUNTER_FRAMES.length);
  const bottom = lerpKeys(SIGN_BOTTOM, f);
  return {
    visible: f > 3 + 1e-7 && f < 293 - 1e-7,
    arcTop: lerpKeys(ARC_TOP, f), arcX: lerpKeys(ARC_X, f), radius: lerpKeys(RADIUS, f),
    shift: departure(f), smear: (departure(f + .5) - departure(f - .5)) / 16, zoom,
    signX: lerpKeys(SIGN_X, f) - .22, signY: bottom - 60.3 * zoom + .18,
    signScaleX: f < 54 ? lerpKeys(SIGN_WIDTH, f) / 185.45 : zoom,
    panelScale: (320 - panelLeft) / 280.5,
    counter, digitColor: colorAt(DIGITS, f),
    field: f >= 124 - 1e-7 ? target.field : '#' + colorAt(FIELD, f).toString(16).padStart(6, '0'),
    grip, pointerX, pointerY: lerpKeys(POINTER_Y, dragging ? centerFrame : approach),
    scroll: lerpKeys(SCROLL, f) * (target.rows - 1) / 6,
    joinWidth: lerpKeys(JOIN_WIDTH, f), joined: centerFrame + 1e-7 >= 193,
  };
}

export type Pose = ReturnType<typeof pose>;
