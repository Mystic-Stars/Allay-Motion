import type { ParamValues } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';

// 引擎首、末端点都出图。原片共 349 帧，首尾各留足一个快门窗口。
export const SEG = { inStart: 1, inEnd: 148, outStart: 282, outEnd: 347 };
export const CARD_FRAMES = [163, 170, 177, 184] as const;
export const DURATION = refDurations(SEG);
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const phase = (f: number, a: number, b: number) => clamp((f - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);

export function clock(params: Readonly<ParamValues>, fps: number) {
  const seconds = (key: keyof typeof DURATION, max: number) =>
    Math.max(0.2, Math.min(max, num(params[key], DURATION[key])));
  const windows = overlayWindows(fps, seconds('inDuration', 3), seconds('hold', 12), seconds('outDuration', 3));
  return {
    duration: windows.duration,
    time: (frame: number) => timeAtRef(frame, windows, SEG),
    sample(t: number) {
      const visible = t > windows.in.start + 1e-9 && t < windows.out.end - 1e-9;
      // 秒数经过正反两次线性换算，避免整数帧恰好落到触发点左侧。
      const raw = refFrameAt(t, windows, SEG);
      const f = Math.round(Math.max(0, Math.min(348, raw)) * 1e7) / 1e7;
      return { f, visible };
    },
  };
}

export function funds(params: Readonly<ParamValues>) {
  const raised = Math.round(Math.min(9999, Math.max(0, num(params.raised, 36))));
  const goal = Math.round(Math.min(9999, Math.max(1, num(params.goal, 100))));
  const unit = str(params.unit, '').trim();
  return {
    raised, goal, reached: raised >= goal, visible: raised >= goal || bool(params.showProgress, false),
    fraction: Math.min(1, raised / goal), label: [`${raised} / ${goal}`, unit].filter(Boolean).join(' '),
  };
}

// 量测直播窗右边缘。入场是独立缩窗，出场是整页跟随直播窗一起推近。
const RIGHT = [
  [34, 640], [38, 634], [42, 624], [46, 608], [48, 597], [50, 584], [52, 568], [54, 549],
  [56, 528], [58, 504], [60, 481], [62, 460], [64, 443], [66, 430], [68, 421], [70, 413],
  [72, 408], [74, 403], [76, 400], [78, 397], [80, 395], [83, 393], [87, 391.5],
  [306, 391.5], [311, 393], [315, 398], [319, 407], [321, 414], [323, 424], [325, 439],
  [327, 459], [329, 486], [331, 516], [333, 544], [335, 568], [337, 588], [339, 603],
  [341, 616], [343, 625], [345, 632], [347, 636], [348, 638],
] as const;

export function streamAt(f: number) {
  const full = clamp((lerpKeys(RIGHT, f) - 391.5) / 248.5);
  const header = lerpKeys([[55, 0], [58, 5], [60, 12], [62, 18], [64, 22], [66, 26], [70, 30],
    [74, 33], [80, 35], [86, 35.6]], f);
  const avatar = lerpKeys([[70, 0], [76, 0.12], [79, 0.26], [82, 0.55], [84, 0.72], [87, 0.84],
    [90, 0.91], [96, 0.98], [109, 1]], f);
  const donate = lerpKeys([[84, 0], [90, 0.17], [93, 0.32], [96, 0.63], [99, 0.8], [104, 0.93],
    [110, 1], [118, 1], [125, 0.85], [134, 0.78], [141, 0.78], [149, 0.94], [160, 1]], f);
  const follow = lerpKeys([[107, 0], [116, 0.17], [120, 0.37], [124, 0.7], [128, 0.85],
    [134, 0.96], [144, 1]], f);
  const invert = smooth(phase(f, 197, 228));
  const scene = f < 142 ? 'flight' : f < 235 ? 'arena' : 'podium';
  return { full, header, avatar, donate, follow, invert, scene };
}

export const CHAT = { limit: 12, step: 23, bottom: 282 } as const;

// 保留开场首条和第一次上滚的实测时点。只在弹窗停留段加快长列表，
// 退出开始前让末行停到 y=247，离开下沿淡化区，短列表也不再继续滚空。
export function chatOffset(f: number, count: number = CHAT.limit) {
  const firstY = lerpKeys([[110, 288], [117, 270]], f);
  const period = 23.5;
  const end = 140 + (count - 1) * period;
  const frame = f + Math.max(0, end - SEG.outStart) * phase(f, SEG.inEnd, SEG.outStart);
  let scroll = 0;
  for (let i = 0; i < count; i++) scroll += phase(frame, 127 + i * period, 140 + i * period);
  return firstY - CHAT.step * scroll;
}

export function panelAt(f: number) {
  const top = lerpKeys([[148, 81], [149, 77], [151, 72], [153, 69], [156, 66.5], [159, 64.5], [163, 62.6],
    [168, 61.9], [176, 62], [184, 62.7], [194, 63.6], [208, 65.6], [224, 67.6], [240, 69],
    [253, 70], [267, 70.5], [279, 70.2], [295, 69.6]], f);
  const gray = lerpKeys([[148, 255], [149, 244], [150, 228], [151, 210], [152, 190], [153, 169],
    [154, 152], [155, 134], [156, 120], [157, 105], [158, 94], [159, 82], [160, 74], [161, 65],
    [162, 56], [163, 48], [164, 40], [165, 40], [166, 31], [168, 24], [170, 17], [172, 13], [175, 9]], f);
  // 第 148 帧右侧为 164 灰；按线性空间的白色覆盖深底换算合成不透明度。
  const opacity = lerpKeys([[147, 0], [148, 0.38], [149, 1], [281, 1], [284, 0.97], [286, 0.91],
    [288, 0.82], [290, 0.68], [292, 0.48], [293, 0.35], [294, 0.2], [295, 0.08], [296, 0]], f);
  const blur = smooth(phase(f, 148, 165)) * (1 - smooth(phase(f, 282, 297)));
  const title = lerpKeys([[164, 0], [173, 0.09], [179, 0.19], [184, 0.29], [188, 0.54], [192, 0.76],
    [198, 0.89], [205, 0.97], [214, 1]], f);
  return { top, gray, opacity, blur, title };
}

const OPEN_HEIGHT = [[-1, 0], [0, 42], [1, 59], [2, 69], [3, 78], [5, 90], [7, 99],
  [9, 107], [11, 112], [14, 118], [17, 123], [21, 129], [25, 132], [29, 135], [34, 138],
  [39, 139.5], [44, 140.6]] as const;
const OPEN_WIDTH = [[-1, 0], [0, 29], [1, 40], [2, 46], [3, 52], [5, 59], [7, 64],
  [9, 68], [11, 71], [14, 75], [18, 79], [24, 82], [29, 84], [34, 85.3], [44, 86]] as const;

export function cardAt(f: number, start: number, chosen: boolean) {
  // 首个输出帧的快门前半程也要显示首个姿态，不能让第一张卡只曝光半帧。
  const age = f < start - .5 ? f - start : Math.max(0, f - start);
  const press = chosen ? lerpKeys([[208, 1], [209, 0.955], [210, 0.91], [212, 0.86], [215, 0.817],
    [219, 0.785], [224, 0.755], [230, 0.739], [236, 0.727], [238, 0.73], [239, 0.79],
    [241, 0.846], [244, 0.89], [248, 0.943], [252, 0.978], [258, 0.995], [264, 1]], f) : 1;
  const green = chosen ? lerpKeys([[201, 0], [208, 0.1], [215, 0.28], [222, 0.5], [227, 0.68], [229, 0.76],
    [233, 0.86], [240, 1], [242, 1], [245, 0.92], [249, 0.81], [252, 0.74], [255, 0.42], [258, 0.24],
    [263, 0.04], [266, 0]], f) : 0;
  const h = lerpKeys(OPEN_HEIGHT, age);
  const w = lerpKeys(OPEN_WIDTH, age);
  // 展开以上边为轴。按压改以卡片中心为轴，第一张约向上偏 4 px。
  const centerY = 46.7 + h / 2 - 14 * (1 - press);
  const icon = lerpKeys([[10, 0], [12, 0.09], [15, 0.32], [18, 0.53], [22, 0.73],
    [26, 0.85], [31, 0.94], [37, 0.985], [43, 1]], age);
  const name = lerpKeys([[12, 0], [17, 0.08], [26, 0.24], [31, 0.4], [37, 0.66],
    [42, 0.82], [49, 0.94], [55, 1]], age);
  const price = lerpKeys([[16, 0], [20, 0.21], [27, 0.36], [34, 0.64], [40, 0.91], [46, 1]], age);
  const detail = lerpKeys([[33, 0], [39, 0.16], [45, 0.38], [51, 0.78], [56, 0.94], [60, 1]], age);
  return { visible: age >= 0, width: w * press, height: h * press, centerY, press, green, icon, name, price, detail };
}

export function cursorAt(f: number) {
  const x = lerpKeys([[86, 546], [90, 552], [96, 559], [102, 564], [108, 567], [116, 570], [128, 573],
    [141, 573], [150, 569], [156, 562], [162, 551], [168, 535], [174, 519], [178, 501], [182, 474],
    [186, 434], [190, 384], [192, 353], [194, 324], [196, 295], [198, 271], [200, 253],
    [202, 238], [204, 226], [206, 217], [208, 212], [210, 210], [216, 211], [248, 210]], f);
  const y = lerpKeys([[86, 360], [90, 346], [96, 333], [102, 327], [108, 322], [116, 317], [126, 314],
    [141, 315], [150, 310], [156, 302], [162, 289], [168, 271], [174, 253], [180, 236], [184, 226],
    [188, 220], [190, 217], [192, 215], [196, 211], [202, 209], [207, 209], [210, 209], [216, 213],
    [232, 214], [244, 215], [248, 216]], f);
  const scale = lerpKeys([[86, 1], [99, 1.07], [113, 1.04], [126, 0.8], [140, 0.75], [154, 0.93],
    [166, 1.2], [178, 1.32], [204, 1.4], [210, 1.18], [217, 1.02], [238, 1], [260, 1.26]], f);
  return { x, y, scale, opacity: f < 86 ? 0 : 1 - phase(f, 282, 296) };
}

// 计时与标题的擦入独立。f116、139 按左端至最后一个可见字形的距离标定。
export function profileReveal(f: number) {
  return {
    title: lerpKeys([[91, 0], [94, .07], [104, .09], [114, .25], [116, .31], [120, .47], [124, .69], [126, .95], [128, 1]], f),
    clock: lerpKeys([[96, 0], [116, .58], [126, .76], [139, .79], [146, .91], [153, 1]], f),
    viewers: lerpKeys([[87, 0], [116, .68], [126, .94], [139, 1]], f),
  };
}
