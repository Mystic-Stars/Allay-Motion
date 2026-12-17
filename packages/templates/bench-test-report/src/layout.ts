// C210，原片 60。按 960×540 布局，左上为原点，参考帧率 60。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 25, outStart: 397, outEnd: 418 };
export const INSERT = [15, 20, 27, 33, 39, 45, 52, 58, 64];
export const ROWS = [122, 184];
export const CUES = { enter: 2, report: 122, exit: 413 };

// 480 宽下分别量中线和上沿。进场时露出左半，退场时抹去左半。
export function wipeAt(f: number) {
  const leaving = f >= SEG.outStart;
  const middle = leaving
    ? lerpKeys([[397, -22], [399, -10], [401, -1], [402, 3], [404, 14], [406, 28], [408, 47], [410, 70], [411, 90], [412, 102], [413, 124], [414, 149], [415, 172], [416, 209], [417, 256], [418, 333], [419, 500]], f)
    : lerpKeys([[0, -36], [1, 7], [2, 48], [3, 94], [4, 138], [5, 179], [6, 207], [7, 251], [8, 281], [9, 303], [10, 333], [12, 373], [14, 405], [16, 431], [18, 452], [20, 468], [22, 480], [25, 495], [28, 504]], f);
  const bend = leaving
    ? lerpKeys([[401, 15], [410, 19], [414, 17], [416, 24], [417, 34], [418, 45]], f)
    : lerpKeys([[2, 86], [3, 58], [4, 39], [5, 32], [8, 22], [12, 17], [20, 15]], f);
  return { middle: middle * 2, bend: bend * 2, direction: leaving ? -1 : 1 };
}

// 林间开口向左上移动、远灯向右下移动。按两者的间距拟合绕画心推近的镜头。
export function backgroundZoom(f: number) {
  return 1 + (f - 200) * 0.00045;
}

export function plateAt(f: number, frame: number) {
  const x = lerpKeys([[14, 407], [16, 428], [18, 446], [20, 460], [22, 472], [24, 482], [28, 497], [32, 507], [36, 515], [40, 522], [46, 529], [52, 534], [60, 538], [70, 543], [80, 548], [90, 554], [100, 566], [104, 574], [108, 586], [110, 592], [112, 600], [114, 610], [116, 624], [118, 640], [120, 662], [122, 688]], f);
  const alpha = frame + 1e-6 >= ROWS[0]! ? 0 : lerpKeys([[14, 0], [23, 1], [110, 1], [112, 0.84], [116, 0.47], [120, 0.09], [121, 0]], f);
  return { x, alpha, count: INSERT.filter((start) => frame + 1e-6 >= start).length };
}

export function rowAt(f: number, frame: number, i: number) {
  const age = f - ROWS[i]!;
  return {
    x: lerpKeys([[0, 446], [4, 464], [8, 474], [14, 482], [18, 486], [28, 488]], age) - i * lerpKeys([[0, 1], [8, 1], [16, 1], [26, 4]], age),
    y: 346 + 53.5 * i,
    alpha: frame + 1e-6 < ROWS[i]! ? 0 : lerpKeys([[-1, 0], [0, 0.13], [4, 0.71], [7, 1]], age),
  };
}

export function rowText(label: string, value: number, show: boolean) {
  return show ? `${label.trim()}  ${value}`.trim() : label.trim();
}

export function showReadings(mode: string, first: number, second: number) {
  return mode === 'always' || (mode === 'auto' && (first !== 60 || second !== 60));
}

export function titleAt(f: number) {
  const x = lerpKeys([[6, 316], [10, 383], [12, 411], [14, 425], [16, 437], [18, 445], [20, 451], [24, 461], [30, 471], [40, 476]], f);
  return { x, alpha: lerpKeys([[6, 0], [9, 0.46], [12, 1]], f) };
}

// 舞台坐标向上，物品与界面各自的设计坐标向下。窄画幅为投影预留一条独立的空隙。
export function composition(width: number, height: number) {
  const wide = width / height > 1.25;
  const fit = wide ? Math.min(width / 960, height / 540) : Math.min(width / 500, height / 850);
  return {
    wide, fit,
    uiX: wide ? -480 : -622, uiY: wide ? 270 : 94,
    itemX: wide ? 487 : 248, itemY: wide ? 270 : 514,
    shadowY: wide ? -230 : 22,
  };
}

export function exhibitAt(f: number) {
  const phase = (f - 50) * Math.PI / 100;
  return {
    x: lerpKeys([[1, 46], [8, 164], [12, 196], [20, 237], [28, 244], [40, 248]], f),
    y: 293 + 11 * Math.cos(phase),
    tilt: 44 + 2.4 * Math.sin(phase),
    width: 0.96 + 0.04 * Math.cos(phase),
    scale: lerpKeys([[2, 0.86], [18, 1]], f),
  };
}
