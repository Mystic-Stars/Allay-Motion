import { lerpKeys } from '../../_lib/src/ref-track';

// C121 原片 59。首尾均保留棋盘停顿，进入和离开各用独立的网格圆心。
export const SEG = { inStart: 1, inEnd: 60, outStart: 209, outEnd: 258 };
export const STOPS = [33, 87, 138] as const;
export const NOTES = [62, 78, 94] as const;
export const clamp = (t: number) => Math.min(1, Math.max(0, t));

export function wipeAt(f: number) {
  const out = f >= SEG.outStart;
  const radius = out
    ? lerpKeys([
        [209, 0], [210, 19.2], [211, 33], [212, 39], [213, 62], [214, 89.75], [215, 116.43], [216, 156.3],
        [217, 196], [218, 234.4], [219, 270], [220, 302.45], [221, 328.42], [222, 352.9], [223, 373.3], [224, 392],
        [225, 408.92], [226, 424.5], [227, 436.7], [228, 451.14], [229, 460.7], [230, 471.2], [231, 482.8],
        [232, 489.4], [233, 499.5], [234, 505], [235, 516.8], [236, 520.5], [237, 527], [238, 529.75], [239, 540], [240, 560],
      ], f)
    : lerpKeys([[6, 971], [7, 979], [8, 991], [10, 1015], [12, 1054], [14, 1109], [16, 1184], [18, 1279], [20, 1372], [22, 1459], [24, 1534], [26, 1598], [28, 1653], [30, 1701], [33, 1760], [36, 1810], [39, 1853], [42, 1889], [45, 1919], [48, 1944], [51, 1968], [54, 1987], [55, 1995], [56, 1998.7], [57, 2006], [58, 2011.8], [59, 2016], [60, 2019], [61, 2026], [62, 2026.8], [63, 2036], [64, 2039], [65, 2041], [67, 2046], [68, 2049]], f);
  return { out, radius };
}

export function indexedMode(mode: string, step: number, stats: readonly string[]) {
  return mode === 'indexed' || (mode === 'auto' && (step !== 55 || stats.some((s, i) => s !== `切面 ${i + 1}` && s !== `Facet ${i + 1}`)));
}

// 止动模式只从角度求槽号，不用上次的读数。每一段先静止，再加减速至下一槽。
export function dialAt(f: number, step: number) {
  const turn = (from: number, to: number) => {
    const u = clamp((f - from) / (to - from));
    return u * u * (3 - 2 * u);
  };
  const turns = turn(47, STOPS[1]) + turn(100, STOPS[2]);
  // 从秒换算回参考帧可能略小于半角，两侧真正的子帧仍连续旋转。
  return { angle: step * turns, slot: Math.min(2, Math.floor(turns + .5 + 1e-9)) };
}

export function poseAt(f: number) {
  return {
    x: lerpKeys([[16, -120], [20, 6], [25, 96], [30, 159], [35, 194], [40, 213], [45, 223], [50, 229], [60, 233], [75, 235], [90, 235], [115, 227], [140, 221], [155, 219], [180, 220], [210, 224]], f),
    y: lerpKeys([[22, 280], [35, 295], [52, 297], [75, 286], [100, 269], [125, 253], [145, 247], [155, 248], [180, 263], [205, 286], [220, 295]], f),
    // 连续绕竖轴转动，越过薄边后露出另一面。宽度余弦无法区分正反面。
    yaw: lerpKeys([[15, -45], [35, 0], [50, 27], [65, 66], [75, 90], [90, 132], [110, 180], [125, 206], [140, 236], [155, 270], [170, 301], [190, 329], [210, 350], [225, 360]], f),
  };
}

export function headingAt(f: number, index: number, count: number, second: boolean) {
  const age = f - 25 - 20 * index / Math.max(1, count - 1) - (second ? 1 : 0);
  return {
    rise: lerpKeys([[0, 230], [3, 119], [7, 33], [11, -14], [15, -29], [19, -27], [23, -17], [27, -7], [31, -1], [35, 2], [39, 1.5], [46, 0]], age),
    scale: lerpKeys([[0, 0], [3, .58], [7, .88], [11, 1.04], [15, 1.1], [21, 1.08], [32, 1], [37, .99], [45, 1]], age),
    alpha: clamp(age / 2.5),
  };
}

export const NOTE_CUES = [57, 76, 93] as const;

export function noteAt(f: number, start: number, index: number, count: number) {
  const age = f - start - 16 * index / Math.max(1, count - 1);
  return {
    rise: lerpKeys([[0, 5], [3, 3], [9, 0], [12, -1.5], [19, 0]], age),
    scale: lerpKeys([[0, 0], [2, .24], [6, .91], [10, 1.1], [18, 1]], age),
    alpha: clamp(age / 1.5),
  };
}

export function tagAt(f: number) {
  return { left: lerpKeys([[49, 948], [55, 776], [58, 721], [60, 695], [64, 660], [70, 631], [75, 615], [80, 605], [90, 595], [100, 592.5]], f), alpha: clamp((f - 51) / 13) };
}
