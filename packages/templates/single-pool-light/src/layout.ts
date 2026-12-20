import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 45, outStart: 190, outEnd: 215 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
// 遮罩为下方圆心的上半弧。收幕后段蓝光比背景亮，中心高度由两侧的暗边反推。
export function poolAt(f: number, pool: number) {
  const top = lerpKeys([[0, 349], [1, 334], [2, 316], [3, 293], [4, 264], [5, 230], [6, 197], [7, 166],
    [8, 138], [9, 113], [10, 91], [11, 72], [12, 56], [13, 41], [14, 28], [15, 16], [16, 5],
    [18, -14], [20, -31], [22, -45], [25, -61], [29, -82], [35, -105], [185, -105], [189, -85], [190, -79],
    [192, -67], [195, -51], [198, -30], [200, -12], [201, 0], [202, 12], [203, 25], [204, 40],
    [205, 58], [206, 77], [207, 101], [208, 128], [209, 160], [210, 202], [211, 245], [212, 285],
    [213, 313], [214, 334], [215, 349], [216, 360]], f);
  const y = lerpKeys([[5, 461], [7, 417], [9, 379], [10, 362], [12, 335], [15, 306], [18, 287],
    [19, 281], [22, 265.5], [26, 250], [30, 238], [34, 228.5], [38, 221], [42, 215], [46, 210.5],
    [50, 207], [55, 204], [60, 202], [66, 201.5], [90, 202], [135, 200.5], [190, 204.5], [204, 204]], f);
  const angle = lerpKeys([[7, .69], [10, .59], [12, .47], [19, .34], [26, .25], [34, .16], [45, .055],
    [55, .012], [65, 0], [90, -.015], [135, .015], [190, -.01]], f);
  const size = lerpKeys([[6, 123], [10, 134], [15, 145], [19, 153], [26, 169], [34, 181], [45, 189], [60, 194]], f);
  const power = lerpKeys([[6, 0], [12, .076], [19, .19], [24, .258], [34, .413], [40, .49],
    [45, .59], [55, .739], [65, .89], [80, 1]], f);
  // 同一弧顶在开、合两段的两端弦高相近。用离中心较远的弦校正半径。
  const centerY = lerpKeys([[-82, 568], [-50, 601], [-15, 632], [16, 635], [91, 624],
    [165, 611], [198, 608], [265, 616], [316, 627], [349, 640]], top);
  const shadow = size * .057;
  return { y, angle, top, centerY, size, power, shadow, width: pool * 1.42, itemZ: 0, poolZ: -168, floor: y + 92 };
}

// 每个字从下方进入，在最高处过冲。整行字距同时展开，最后略微收回。
export function titleAt(f: number, index: number, count: number) {
  const age = f - 31 - index * 15 / Math.max(1, count - 1);
  const spread = lerpKeys([[31, .43], [34, .51], [38, .67], [42, .84], [46, .98], [50, 1.04], [54, 1.04], [64, 1]], f);
  const scale = lerpKeys([[0, 0], [1, .19], [3, .67], [5, .93], [8, 1.12], [13, 1.07], [20, 1]], age);
  const y = lerpKeys([[0, 93], [1, 89], [3, 76], [5, 65], [7, 59], [10, 53], [12, 53],
    [16, 56], [23, 61], [29, 60.5]], age);
  return { spread, scale, y, alpha: clamp(age / 3.5) };
}
export function light(x: number, y: number, width: number) {
  return clamp(1 - (x / width) ** 2 - (y / 24) ** 2);
}

// 把屏幕竖直的投影换回展品的局部坐标。旋转时阴影不会沿水平方向绕行。
export function poolShadow(angle: number, size: number, distance: number) {
  const shift = -distance / size;
  return { x: shift * Math.sin(angle), y: shift * Math.cos(angle) };
}
