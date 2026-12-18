import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 60, outStart: 231, outEnd: 245 };
export const BURST = 71;
export const COOK = 72;

// 960×540 屏幕坐标。入场由鱼身面积开平方反推，退场只改变透明度。
const GROW = [[0, 0], [1, 0.08], [2, 0.18], [3, 0.265], [5, 0.396], [7, 0.48], [10, 0.585], [15, 0.715], [20, 0.788], [25, 0.85], [30, 0.88], [40, 0.954], [50, 0.98], [65, 1]] as const;
const FADE = [[231, 1], [232, 0.98], [233, 0.95], [234, 0.74], [235, 0.505], [236, 0.378], [237, 0.263], [238, 0.205], [239, 0.135], [240, 0.1], [241, 0.09], [242, 0.048], [243.7, 0]] as const;

export function stateAt(f: number, frame: number) {
  const tick = frame + 1e-6;
  return {
    cooked: tick >= COOK,
    scale: lerpKeys(GROW, f),
    alpha: lerpKeys(FADE, f),
    x: lerpKeys([[0, 486], [20, 488.5], [30, 489], [50, 484], [70, 478], [72, 484], [76, 478], [78, 486], [80, 491], [84, 483], [88, 486], [100, 485], [120, 480], [150, 473], [165, 472], [180, 473], [210, 480], [232, 485], [245, 486]], f),
    y: lerpKeys([[0, 267], [15, 267], [35, 268], [65, 270], [71, 271], [72, 265], [76, 253], [80, 273], [84, 265], [88, 269], [105, 268], [120, 268], [150, 273], [170, 274], [190, 273], [220, 268], [245, 268]], f),
    angle: lerpKeys([[0, 0.6], [15, -0.3], [40, -1.5], [65, -2], [71, -2], [72, -2.6], [76, -5.5], [80, 1.6], [84, -3.1], [88, -0.7], [104, -0.6], [145, -0.3], [180, 0.05], [232, 0.3]], f),
  };
}

// 每簇由不同寿命的烟团组成。前两团朝上散开，第三簇的尾粒从物品后面露出。
// 各列是起点、终点、边长、消散帧、初始精灵号、亮度。短寿命的小粒沿用炉色。
const CLUSTERS = [
  [[464, 190, 478, 0, 94, 201, 6, 0.82, 'upper'], [402, 241, 451, 0, 117, 201, 6, 0.87, 'lower'], [427, 178, 394, 15, 48, 141, 6, 0.6]],
  [[383, 196, 347, 62, 58, 172, 6, 0.92], [341, 220, 280, 70, 69, 115, 4, 0.8], [350, 186, 304, 99, 32, 108, 5, 0.96]],
  [[389, 370, 373, 337, 139, 124, 4, 0.86], [399, 280, 431, 85, 45, 234, 5, 0.89, 'tail'], [438, 361, 468, 69, 51, 236, 7, 0.97, 'tail']],
  [[416, 243, 467, 87, 53, 186, 5, 0.76], [475, 390, 398, 340, 62, 144, 5, 0.48], [523, 347, 552, 248, 39, 107, 5, 0.45], [413, 421, 399, 343, 47, 107, 5, 0.6]],
  [[532, 190, 567, 15, 68, 180, 7, 0.83]], [[554, 282, 595, 32, 52, 165, 7, 0.9]],
  [[449, 372, 511, 36, 84, 218, 7, 0.84]], [[402, 236, 339, 55, 48, 154, 6, 0.9]], [[583, 249, 620, 75, 58, 163, 7, 0.69]],
] as const;

export function plumes(count: number) {
  return CLUSTERS.slice(0, count).flat();
}

export function particleAt(p: ReturnType<typeof plumes>[number], f: number, frame: number) {
  const [x, y, endX, endY, size, end, start, alpha] = p;
  const age = Math.max(0, Math.min(1, (f - BURST) / (end - BURST)));
  const drift = 1 - (1 - age) ** 2;
  const tick = frame + 1e-6;
  const progress = Math.max(0, (tick - BURST) / (end - BURST));
  // 两团主烟先在原位膨开，再迅速升高。最后两粒保留到消失前一帧。
  const profile = p[8];
  const main = profile === 'upper' || profile === 'lower';
  const tail = profile === 'tail';
  const rise = age * (tail ? 0.77 + 0.23 * age : 0.55 + 0.45 * age);
  const height = profile === 'upper'
    ? lerpKeys([[71, 178], [78, 176], [90, 167], [106, 157], [130, 102], [150, 60], [180, 30], [201, -32]], f)
    : profile === 'lower'
      ? lerpKeys([[71, 238], [78, 230], [90, 212], [106, 177], [130, 129], [150, 108], [180, 33], [201, -36]], f)
      : y + (endY - y) * rise;
  const stage = main ? lerpKeys([[71, 5], [72, 6], [74, 5], [91, 5], [108, 5], [130, 4], [150, 3], [165, 3], [180, 2], [194, 0]], tick) : start - (start + 1) * progress;
  return {
    x: x + (endX - x) * drift,
    y: height,
    size,
    index: Math.max(0, main ? Math.round(stage) : Math.ceil(stage)),
    alpha: tick < BURST || tick >= end ? 0 : alpha * Math.min(1, (end - f) / (tail ? 1 : 5)),
  };
}
