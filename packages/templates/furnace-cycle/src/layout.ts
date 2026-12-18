// C187，参考片 57。以下坐标按 1920×1080、60 fps，左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 29, outStart: 220, outEnd: 245 };
export const CUES = { enter: 5, fuel: 13, feed: 32, ignite: 34, done: 123, exit: 222 };
export const RESET = 118;
export const RESULT = 119;
// 14 行中只有上面 13 行带火色，最底一行是灰色阴影。按原片的可见高度裁切。
export const FLAME = { y: 513, height: 156 };
const FIRE_HEIGHT = [
  [34, FLAME.height * 13 / 14], [38, 140], [50, 122], [60, 102], [70, 86], [80, 66],
  [90, 50], [100, 32], [110, 16], [115, 6], [116, 4],
] as const;
export const TITLE = { x: 525.5, y: 217, width: 319, size: 8.18 };
export const SLOTS = [
  { key: 'feed', x: 525.5, y: 275.5, w: 204.5, h: 204, cx: 622.5, cy: 372.5, size: 196, count: 1, digit: 8.2, right: 8, bottom: 38 },
  { key: 'fuel', x: 525.5, y: 686, w: 204.5, h: 204, cx: 629, cy: 790, size: 184, count: 2, digit: 8.2, right: 5, bottom: 36 },
  { key: 'result', x: 1162, y: 435.5, w: 297, h: 294, cx: 1309, cy: 579, size: 240, count: 64, digit: 11.65, right: 13, bottom: 66 },
] as const;

// 背板先铺满，标题与槽位此时仍在上行。退出也保留两条边之间的间距。
const PANEL = [
  [3.17, 1080], [4, 995], [5, 834], [6, 629], [7, 452], [8, 324], [9, 220], [10, 138], [11, 72], [12, 14], [13, 0],
  [224, 0], [225, 11], [226, 146], [227, 286], [228, 424], [229, 542], [230, 643], [231, 736], [232, 811],
  [233, 873], [234, 922], [235, 969], [236, 1005], [237, 1036], [238, 1062], [238.84, 1080],
] as const;
const CONTENT = [
  [6, 912], [7, 736], [8, 606], [9, 502], [10, 420], [11, 352], [12, 295], [13, 247], [14, 207], [15, 172],
  [16, 142], [17, 116], [18, 94], [19, 74], [20, 58], [21, 45], [22, 34], [23, 24], [24, 16], [25, 10], [26, 6],
  [27, 3.5], [28, 2.5], [29, 2], [40, 1.5], [70, -0.5], [80, 0], [100, 2], [118, 2], [140, -0.5], [160, -0.5],
  [190, 1], [220, 0], [221, 11], [222, 43], [223, 98], [224, 181], [225, 294], [226, 429], [227, 569],
  [228, 706], [229, 824], [230, 925], [231, 1018], [232, 1093],
] as const;

export function positionAt(f: number) {
  const panel = lerpKeys(PANEL, f);
  const x = lerpKeys([[40, 4], [80, 0], [102, -2], [118, -2], [140, -1], [160, 0], [210, 3.5]], f);
  return { panel, x, y: lerpKeys(CONTENT, f) };
}

// 材料和数量共用缩放原点。前一帧的快门不能提前采到另一种物品。
export function cycleAt(f: number, frame: number) {
  const tick = frame + 1e-6;
  const burning = tick >= CUES.ignite && tick < RESET;
  return {
    fuel: tick < CUES.fuel ? 0 : lerpKeys([[13, 0.18], [14, 0.41], [15, 0.63], [16, 0.85], [17, 1], [19, 1.09], [22, 1.05], [26, 1]], f),
    feed: tick < CUES.feed || tick >= RESULT ? 0 : lerpKeys([[32, 0.075], [33, 0.25], [34, 0.44], [35, 0.66], [36, 0.86], [37, 1], [38, 1.09], [40, 1.09], [43, 1.03], [45, 1]], f),
    result: tick < RESULT ? 0 : lerpKeys([[119, 0.27], [120, 0.72], [121, 0.9], [122, 1], [123, 1.04], [125, 1.07], [126, 1.06], [128, 1.01], [130, 1]], f),
    // 第 118 帧灰箭头已复位，上槽还有原料。白箭头先走过精灵左边的一列留白。
    arrow: burning ? lerpKeys([[34, 0], [38, 18], [80, 144], [117, 256]], f) : 0,
    // 原片点火与熄火的边界帧各有一次短淡化，灰色底图保持不变。
    fireAlpha: burning ? lerpKeys([[34, 0.58], [35, 1], [116, 1], [117, 0.66]], f) : 0,
    flame: burning ? 1 / 14 + lerpKeys(FIRE_HEIGHT, f) / FLAME.height : 0,
  };
}
