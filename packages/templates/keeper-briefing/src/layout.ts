// C282 委托人案页，参考片 175 的帧号，从零开始。坐标以 640 × 360 左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';
export const SEG = {
  inStart: 1,
  inEnd: 108,
  outStart: 290,
  outEnd: 318
};
export const CUES = [17, 25, 48, 85, 100, 296] as const;

// 以标题上沿和光带右端的高度分别量面板和圆弧。入场结束后每 120 帧浮动一周。
export function panelOffset(f: number) {
  if (f >= 60) return 7.2 * Math.cos((f - 135) * Math.PI / 60) - 1.7;
  return lerpKeys([[12, 194], [18, 158], [23, 104], [25, 77], [26, 68], [28, 54], [30, 42],
    [32, 32], [35, 20], [38, 11], [40, 6], [42, 2], [45, -1.2], [48, -3], [53, -5], [60, -6.79]], f);
}

// 同行各字在固定的最终字位内长大，短行和长行的完成时间各自固定。
const intervals = [[11, 22], [23, 42], [23, 46], [28, 50], [41, 49], [45, 56], [75, 87], [86, 105], [86, 106]] as const;
export function letterScale(f: number, row: number, index: number, count: number) {
  const [start, end] = intervals[row]!;
  if (row === 2) {
    const j = index * 4 / Math.max(1, count - 1);
    const startAt = lerpKeys([[0, 23], [1, 26], [2, 30], [3, 33], [4, 37]], j);
    const span = lerpKeys([[0, 9], [1, 8], [2, 9], [3, 10], [4, 9]], j);
    return lerpKeys([[0, 0], [2, .35], [4, .62], [6, .84], [8, .98], [9, 1]], (f - startAt) * 9 / span);
  }
  const rise = Math.min(end - start, row === 6 ? 3.5 : row >= 7 ? 4 : 7);
  const local = f - start - (end - start - rise) * index / Math.max(1, count - 1);
  return Math.min(1, Math.max(0, local / rise));
}

export function pose(f: number, i = 0) {
  const [start, end] = intervals[i] ?? intervals[0];
  return {
    exit: lerpKeys([[290, 0], [290.5, -4], [291, -13], [292, -68], [293, -216], [294, -359], [295, -447], [296, -505], [298, -576], [300, -616], [303, -645]], f),
    show: lerpKeys([[start, 0], [end, 1]], f),
    dy: 2 * Math.sin((f - 5) * .021),
    panel: panelOffset(f),
    arc: f >= 60 ? panelOffset(f) + 1.7 : lerpKeys([[15, 89], [23, 66], [29, 40], [33, 25], [38, 11], [42, 5], [47, 2], [54, -4], [60, -5.09]], f),
    tip: lerpKeys([[11, 360], [12, 290], [13, 245], [14, 211], [15, 126], [16, 64], [17, 21],
      [18, 12], [19, 9], [20, 6], [21, 4], [22, 2], [23, .35], [24, 0]], f),
    // 银色下尖在进场时偏向中心右侧。第 59 帧后两尖对齐，跟随光带摆动。
    gemY: f >= 59 ? 240.7 + panelOffset(f) + 1.7 : lerpKeys([[19, 453], [24, 382], [25, 368], [26, 355],
      [28, 332], [29, 320], [30, 312], [33, 291], [35, 280], [37, 271], [40, 259], [42, 253],
      [46, 245], [50, 240], [54, 238], [59, 235.8]], f),
    gemX: lerpKeys([[19, 441], [26, 463], [30, 469], [33, 473], [35, 476], [41, 483], [47, 489], [54, 493], [59, 494]], f),
    radius: lerpKeys([[24, 33], [30, 34], [37, 35], [48, 36], [59, 36.5]], f),
    angle: lerpKeys([[18, .72], [26, .58], [30, .44], [33, .35], [37, .26], [42, .17], [47, .105], [54, .025], [59, 0]], f)
  };
}

// 兰花叶尖在菱形中心左偏，修正量随菱形的转角一起变化。自选物品仍居中。
export function itemCentre(f: number, orchid: boolean) {
  const { gemX, gemY, angle, radius } = pose(f);
  const k = orchid ? radius / 36.5 : 0;
  return {
    x: gemX - k * (6 * Math.cos(angle) + 11 * Math.sin(angle)),
    y: gemY - k * (11 * Math.cos(angle) - 6 * Math.sin(angle)),
  };
}

// 烟尖按原帧出现，主干之间的空隙在入场中段稍晚合拢。
export function plumeFrame(f: number) {
  return lerpKeys([[11, 11], [14, 14], [16, 15.72], [18, 17.76], [20, 19.91], [23, 22.9], [26, 26], [35, 35]], f);
}
