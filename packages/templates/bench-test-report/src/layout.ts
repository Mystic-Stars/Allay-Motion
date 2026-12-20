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
    ? lerpKeys([[397, -18], [398, -13], [399, -10], [401, -1], [402, 3], [404, 14], [406, 28], [408, 47], [410, 70], [411, 85], [412, 101], [413, 121], [414, 144], [415, 172], [416, 209], [417, 256], [418, 333], [419, 500]], f)
    : lerpKeys([[0, -36], [1, 7], [2, 48], [3, 94], [4, 138], [5, 179], [6, 221], [7, 252], [8, 283], [9, 307], [10, 334], [11, 355], [12, 375], [13, 392], [14, 406], [16, 432], [18, 453], [20, 469], [22, 481], [25, 494], [28, 504]], f);
  const bend = leaving
    ? lerpKeys([[398, 16], [401, 15], [410, 19], [414, 21], [416, 25], [417, 34], [418, 45]], f)
    : lerpKeys([[2, 86], [3, 58], [4, 44], [5, 32], [6, 30], [7, 25], [8, 24], [12, 17], [20, 15]], f);
  return { middle: middle * 2, bend: bend * 2, direction: leaving ? -1 : 1 };
}

// 林间开口向左上移动、远灯向右下移动。按两者的间距拟合绕画心推近的镜头。
export function backgroundZoom(f: number) {
  return 1 + (f - 200) * 0.00045;
}

export function plateAt(f: number, frame: number) {
  const x = lerpKeys([[14, 407], [16, 428], [18, 446], [20, 460], [22, 472], [24, 482], [28, 497], [32, 507], [36, 515], [40, 522], [46, 529], [52, 534], [60, 538], [70, 543], [80, 548], [90, 554], [100, 566], [104, 574], [108, 586], [110, 592], [112, 600], [114, 610], [116, 624], [118, 640], [120, 662], [122, 688]], f);
  const alpha = frame + 1e-6 >= ROWS[0]! ? 0 : lerpKeys([[14, 0], [23, 1], [110, 1], [112, 0.84], [116, 0.47], [120, 0.09], [121, 0]], f);
  // 多层槽边和底板相叠。按实拍绿色通道的淡入淡出曲线补偿线性混合。
  return { x, alpha: Math.pow(Math.max(0, alpha), 2.55), count: INSERT.filter((start) => frame + 1e-6 >= start).length };
}

export function rowAt(f: number, frame: number, i: number) {
  const age = f - ROWS[i]!;
  return {
    x: lerpKeys([[0, 446], [4, 464], [8, 474], [14, 482], [18, 486], [28, 488]], age) - i * lerpKeys([[0, 1], [8, 1], [16, 1], [26, 4]], age),
    y: 346 + 53.5 * i,
    // 两行首个可见帧的亮度不同。用线性不透明度匹配 54、108、162、217、255 的白字峰值。
    alpha: frame + 1e-6 < ROWS[i]! ? 0 : lerpKeys([[-1, 0], [0, 0.037], [1, 0.15], [2, 0.362], [3, 0.694], [4, 1]], age + 2 * i),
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
    x: lerpKeys([[1, 46], [8, 186], [12, 207], [16, 224], [20, 236], [28, 244], [40, 248]], f),
    y: 293 + 11 * Math.cos(phase),
    tilt: 45 + 0.95 * Math.cos(phase),
    width: 0.966 + 0.021 * Math.sin(phase),
    scale: lerpKeys([[2, 0.86], [18, 1]], f),
    // 投影与展品同周期，起伏略小。窄幅仍保留上下两栏的安全间隔。
    shadowLift: 13.5 - 9.5 * Math.cos(phase),
  };
}
