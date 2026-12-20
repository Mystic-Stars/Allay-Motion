import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 120, outStart: 618, outEnd: 803 };
export const TITLES = [97, 275, 455] as const;
export const ROWS = [125, 148, 171] as const;
export const TURNS = [282, 462] as const;
export const SHEETS = 11;
export const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function metricsMode(mode: string, name: string, labels: readonly string[], values: readonly number[]) {
  return mode === 'metrics' || (mode === 'auto' && (
    (name !== 'Specimen' && name !== '样本簿') || values.some(v => v !== 12)
    || labels.some((s, i) => s !== `指标 ${i + 1}` && s !== `Metric ${i + 1}`)
  ));
}

export function rowAt(f: number, index: number, value: number) {
  const amount = clamp((f - ROWS[index]!) / 12);
  return { amount, length: 216 * value / 100 * amount, units: 268, y: 124 + 78 * index };
}

export function pageCenter(vertical: boolean, side: number) {
  return vertical ? { x: 0, y: -197 * side } : { x: 160 * side, y: 0 };
}

// 封面先放大再回缩，书脊从封面左缘移向画心，合书后沿封底右缘回移。
export function bookAt(frame: number, metrics: boolean) {
  // 读数版在开页末尾收平，合书时从同一位置起步。
  const f = metrics && frame > 120 && frame < 618 ? 120 : frame;
  const lock = metrics ? Math.min(clamp((frame - 100) / 20), clamp((635 - frame) / 17)) : 0;
  const scale = lerpKeys([[0, 0], [1, .112], [6, .593], [10, .924], [13, 1.1], [15, 1.168], [17, 1.206], [19, 1.22], [21, 1.218], [25, 1.175], [30, 1.087], [36, 1.01], [40, .987], [45, .986], [50, 1], [60, 1.038], [70, 1.048], [80, 1.03], [95, 1], [619, 1], [646, 1], [662, 1], [675, 1.03]], f);
  const x = lerpKeys([[0, 489], [1, 472], [6, 394], [10, 342], [13, 314], [15, 302], [17, 296], [19, 294], [21, 294], [25, 302], [30, 316], [36, 328], [40, 336], [45, 344], [50, 360], [55, 386], [60, 408], [65, 424], [70, 438], [75, 451], [81, 461], [90, 470], [100, 477], [120, 486], [135, 489], [260, 489], [275, 486], [330, 485], [448, 485], [510, 488], [600, 488], [619, 495], [630, 510], [640, 538], [645, 559], [650, 582], [655, 604], [660, 618], [665, 628], [675, 637], [685, 646], [691, 651]], f);
  const y = lerpKeys([[0, 280], [10, 272], [19, 269], [40, 271], [70, 270], [100, 267], [150, 273], [170, 273], [190, 271], [220, 265], [265, 268], [330, 270], [370, 268], [400, 266], [450, 273], [500, 270], [550, 266], [575, 264], [619, 270], [650, 275], [660, 278], [663, 284], [666, 295], [670, 316], [675, 357], [680, 426], [684, 512], [685, 537], [688, 639], [689, 683], [690, 737], [691, 793]], f);
  const tilt = lerpKeys([[0, 0], [25, 0], [60, -.015], [80, 0], [100, .022], [150, .048], [170, .05], [190, .037], [220, .005], [240, .006], [275, .016], [310, .012], [350, .02], [370, .011], [400, -.002], [450, .034], [490, .017], [530, .011], [555, -.011], [575, -.012], [615, .01], [650, .025], [663, .021], [684, -.008]], f);
  const close = lerpKeys([[619, 0], [630, .04], [634, .116], [637, .251], [640, .396], [642, .5], [645, .6], [650, .739], [655, .85], [663, .952], [670, 1]], frame);
  const turn = metrics ? 0 : frame < 442 ? 1 : 2;
  const phase = turn ? turnAt(frame - TURNS[turn - 1]!) : 0;
  return { x: x + (480 - x) * lock, y: y + (270 - y) * lock, scale, tilt: tilt * (1 - lock), close, turn, phase, lift: liftAt(frame, metrics) };
}

// 右页刚抬起时外缘先靠近镜头。三次抬页的幅度不同，越脊前已恢复普通投影。
export function liftAt(f: number, metrics: boolean) {
  if (f >= SEG.outStart) return lerpKeys([
    [621, 0], [626, .012], [629, .04], [632, .057], [634, .057], [636, .074],
    [638, .064], [639, .028], [641, .016], [642, 0],
  ], f);
  if (metrics) return 0;
  return lerpKeys([
    [263, 0], [268, .025], [270, .04], [272, .041], [273, .047], [274, .004], [275, 0],
    [442, 0], [448, .021], [451, .032], [452, .029], [453, .038], [454, 0],
  ], f);
}

// 过脊之前旧右页由宽变窄，之后露出新左页。正反两面分别从自身书脊向外排字。
export function turnAt(delta: number) {
  return lerpKeys([[-14, 0], [-10, .035], [-8, .084], [-6, .16], [-4, .263], [-2, .391], [0, .5], [3, .602], [6, .691], [9, .754], [12, .802], [18, .877], [24, .935], [34, .981], [43, 1]], delta);
}

export function fanAt(f: number, i: number) {
  const mid = [73, 77.5, 79.35, 82.8, 85, 87.1, 89.1, 91, 93.3, 95.5, 97.3, 99.2][i]!;
  return lerpKeys([[-12, 0], [-8, .059], [-5, .225], [-2, .39], [0, .5], [2, .576], [5, .666], [8, .735], [12, .8], [17, .872], [23, .937], [31, .984], [38, 1]], f - mid);
}

export function projection(phase: number, vertical: boolean, lift = 0) {
  const depth = Math.sin(Math.PI * phase);
  // 反面在负半轴，透视项反号，外沿宽度补偿仍与正面相同。
  const w = 1 - .164 * Math.abs(depth);
  const perspective = -.164 * depth / (vertical ? 394 : 320);
  const extent = Math.abs(Math.cos(Math.PI * phase)) * w;
  if (vertical || !lift) return { extent, depth, perspective };
  // 书脊保持原高，外沿纵向放大量约为横向的一半。
  const zoom = Math.sqrt(1 + lift);
  return { extent: extent * zoom, depth, perspective: (w / zoom - 1) / 320 };
}

export function impressionAt(age: number) {
  return {
    stain: lerpKeys([[10, 0], [15, .21], [19, .49], [24, .74], [32, .96], [40, 1]], age),
    item: lerpKeys([[11, 0], [15, .4], [19, .69], [24, .86], [32, 1.03], [42, 1]], age),
  };
}

// 扇页落向左侧时，外缘比书脊低。右侧将要翻起的纸页也有短暂的纵向透视。
export function fanEdgeAt(f: number, reverse: boolean) {
  const bottom = reverse
    ? lerpKeys([[81, 0], [90, 15], [100, 16], [120, 13], [138, 0]], f)
    : lerpKeys([[81, 0], [90, 10], [100, 0]], f);
  const top = reverse ? lerpKeys([[90, 0], [120, 3], [138, 0]], f) : -bottom;
  return { height: 1 + (bottom - top) / 394, drop: (bottom + top) / 2 };
}

export function letterAt(age: number, i: number, count: number, title: boolean, subtitle = false) {
  const fraction = i / Math.max(1, count - 1);
  if (!title) return { alpha: clamp((age - 18 - 103 * fraction) / 3.2), spread: 1, offset: 0, scale: 1 };
  // 字母先聚在行内偏右处，再按整行的节奏拉开。副标题另起一拍。
  const line = age - (subtitle ? 5.5 : -1.5) + (subtitle ? 0 : 1.5 * clamp((9 - age) / 6));
  const t = line - fraction * (subtitle ? 6 : 5);
  return {
    alpha: clamp(t / 1.2),
    spread: lerpKeys([[0, 0], [3, .11], [5, .42], [8, .83], [11, 1.15], [14, 1.19], [23, 1]], line),
    offset: lerpKeys([[0, 44], [3, 39], [5, 27], [8, 8], [11, 0], [15, -2], [22, 0]], line),
    scale: lerpKeys([[0, .08], [2, .46], [4, .82], [6, 1.05], [10, 1]], t),
  };
}

// 翻动时露出多少纸面由 projection 决定，不能再用相同的压缩率缩小展品。
// f101、287、463 开始看见三件工具，绘入纸上的图案比右页标题慢慢放大。
export const REVEALS = [101, 287, 463] as const;
export function exhibitAt(f: number, index: number) {
  const age = f - REVEALS[index]!;
  const size = index === 0
    ? lerpKeys([[0, .34], [1, .48], [4, .58], [9, .69], [19, .83], [30, .91], [49, .98], [65, 1]], age)
    : index === 1
      ? lerpKeys([[0, .43], [3, .59], [13, .78], [23, .87], [43, .95], [68, 1]], age)
      : lerpKeys([[0, .68], [7, .78], [17, .85], [37, .93], [57, 1]], age);
  return { size: age >= -.5 ? size : 0, stain: age >= -.5 ? Math.min(1, size + .035) : 0 };
}

// 物品栏工具的握柄沿对角线，先转正再按各页的可见尺寸投影。替换物品按原朝向。
export function exhibitLayout(index: number, id: string) {
  if (index === 0 && id === 'minecraft:diamond_pickaxe') {
    return { x: 158, y: 206, width: -248, height: 240, angle: Math.PI / 4, tint: [1.22, .87, 1.72] as const };
  }
  if (index === 1 && id === 'minecraft:mace') {
    return { x: 161, y: 196, width: 236, height: 219, angle: .705, tint: [.47, .51, .6] as const };
  }
  if (index === 2 && id === 'minecraft:mace') {
    return { x: 163, y: 207, width: 264, height: 185, angle: .81, tint: [.95, .085, 1.14] as const };
  }
  return { x: 160, y: 197, width: 186, height: 186, angle: 0, tint: null };
}
