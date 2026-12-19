// 零基帧号，横屏坐标从 640 × 360 左上角量起。三段分界与音效都跟随同一条时钟。
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

// 导出包含两个端点。最后一帧是 f127，去掉末尾的透明余量，退出窗在 f126 结束。
export const SEGMENTS = { inStart: 1, inEnd: 64, outStart: 108, outEnd: 126 };
export const EVENTS = { reveal: 5, left: 37, right: 38, lift: 44, surround: 67, hit: 118, lines: 119, clear: 122 };
export const RAD = Math.PI / 180;

// 前景头顶高光上沿、额头两侧水平跨度、下颌底沿。末段手持镜头有一次小幅左上回摆。
const top: Keys = [
  [5, 12], [6, 26], [7, 32], [8, 39], [9, 55], [10, 64], [11, 71], [12, 76], [14, 85],
  [17, 95], [21, 107], [25, 116], [30, 125], [36, 134], [42, 141], [48, 147], [54, 151],
  [60, 155], [68, 159], [78, 164], [90, 169], [100, 174], [108, 178], [109, 178],
  [111, 176], [112, 176], [113, 177], [115, 180], [116, 181], [117, 180], [118, 181], [121, 182],
];
const width: Keys = [
  [5, 193], [6, 182], [8, 174], [10, 167], [12, 166], [13, 165], [16, 158], [20, 155], [24, 154],
  [30, 152], [36, 149], [45, 147], [52, 145], [60, 144], [68, 142], [78, 140], [88, 138],
  [101, 135], [109, 135], [115, 137], [118, 139], [121, 141],
];
const chin: Keys = [
  [5, 221], [8, 239], [12, 253], [16, 263], [20, 271], [24, 277], [30, 284],
  [36, 290], [44, 295], [52, 300], [64, 304], [78, 307], [93, 307], [108, 308],
  [111, 305], [116, 311], [121, 313],
];
const frontX: Keys = [[5, 316], [16, 313], [40, 314], [83, 314], [106, 314], [108, 316], [112, 312], [116, 311], [119, 314]];
const nameTop: Keys = [
  [5, -12], [6, -5], [7, 3], [8, 10], [9, 16], [10, 22], [12, 32], [16, 48], [20, 60],
  [25, 72], [30, 81], [36, 90], [42, 97], [45, 100], [54, 108], [60, 112], [70, 117], [80, 122], [118, 138],
];
const nameWidth: Keys = [[5, 163], [8, 154], [12, 147], [20, 141], [30, 136], [40, 133], [54, 130], [72, 127], [118, 121]];
// 在 sRGB 的亮度曲线上取点。文字对象在线性空间混合，转换后再给不透明度。
const nameLevel: Keys = [[51, 1], [54, .96], [56, .84], [58, .77], [62, .71], [66, .63], [70, .53], [73, .47], [75, .36], [77, .25], [79, 0]];

type PointKeys = readonly (readonly [number, number, number])[];
export interface Point { x: number; y: number }

// 两个头部的中心由冠带中线扣除侧倾后得到，武器分别量握点与尖端。
// 37–45 帧和 109–121 帧是加速度最大的两段，保留逐帧控制点。
const leftHead: PointKeys = [
  [36, -63, 146], [37, -49, 145], [38, -35, 144], [39, -22, 143], [40, -10, 142],
  [41, 1, 141], [42, 11, 140], [43, 20, 139], [44, 28, 138], [45, 36, 137],
  [48, 51, 135], [50, 62, 134], [52, 74, 133], [54, 84, 132], [56, 93, 132],
  [60, 107, 132], [64, 118, 132], [68, 127, 132], [72, 135, 132], [76, 141, 132],
  [80, 145, 132], [85, 150, 131], [90, 154, 130], [95, 157, 128], [100, 159, 125],
  [105, 161, 122], [108, 163, 119], [109, 162, 117], [111, 159, 111], [113, 157, 109],
  [115, 155, 107], [116, 155, 106], [117, 155, 104], [118, 155, 102], [119, 155, 99],
  [120, 154, 94], [121, 151, 90],
];
const rightHead: PointKeys = [
  [36, 703, 151], [37, 689, 149], [38, 675, 147], [39, 662, 145], [40, 651, 143],
  [41, 641, 141], [42, 632, 139], [43, 624, 137], [44, 616, 136], [45, 609, 135],
  [48, 590, 133], [50, 578, 132], [52, 568, 132], [56, 551, 132], [60, 539, 132],
  [64, 529, 132], [68, 521, 132], [72, 514, 132], [76, 507, 131], [80, 502, 130],
  [85, 495, 128], [90, 489, 126], [95, 484, 123], [100, 480, 119], [105, 476, 114],
  [108, 476, 110], [109, 475, 108], [111, 472, 101], [113, 470, 99], [115, 468, 97],
  [116, 468, 95], [117, 469, 92], [118, 471, 90], [119, 473, 86], [120, 477, 81], [121, 480, 77],
];
const swordHand: PointKeys = [
  [37, -6, 128], [40, 23, 119], [44, 58, 115], [48, 81, 112], [52, 104, 105],
  [56, 124, 101], [60, 144, 98], [65, 158, 94], [70, 172, 93], [80, 195, 92],
  [90, 210, 89], [100, 224, 86], [108, 238, 88], [111, 241, 87], [113, 242, 90],
  [115, 244, 98], [116, 246, 104], [117, 247, 112], [118, 248, 121],
  [119, 248, 133], [120, 249, 145], [121, 249, 157],
];
const swordTip: PointKeys = [
  [37, -89, 87], [44, -27, 78], [48, -2, 65], [50, 3, 58], [54, 27, 51], [58, 44, 41],
  [62, 60, 35], [66, 74, 30], [70, 85, 27], [74, 94, 25], [78, 103, 23], [82, 110, 21],
  [90, 123, 16], [98, 136, 10], [106, 151, 3], [108, 157, 0], [110, 164, -2],
  [112, 168, -5], [114, 175, -2], [115, 179, 0], [116, 184, 4], [117, 191, 10],
  [118, 200, 21], [119, 209, 35], [120, 220, 58], [121, 226, 87],
];
const tridentHand: PointKeys = [
  [38, 740, 126], [44, 677, 130], [50, 634, 134], [54, 615, 136], [60, 592, 138],
  [66, 579, 140], [72, 568, 140], [80, 553, 140], [90, 540, 140], [100, 532, 139],
  [108, 526, 139], [111, 516, 135], [114, 506, 137], [116, 498, 142], [117, 493, 147],
  [118, 488, 154], [119, 483, 161], [120, 480, 170], [121, 477, 180],
];
const tridentTip: PointKeys = [
  [38, 826, 49], [44, 757, 49], [50, 717, 52], [56, 687, 54], [60, 672, 55],
  [66, 656, 58], [72, 645, 59], [78, 638, 59], [82, 635, 57], [90, 628, 54],
  [98, 624, 49], [106, 626, 44], [111, 629, 42], [113, 633, 44], [114, 635, 47],
  [115, 637, 50], [116, 639, 54], [117, 643, 60], [118, 647, 70], [119, 650, 81],
  [120, 650, 100], [121, 647, 123],
];

function pointAt(out: Point, keys: PointKeys, f: number) {
  let i = 1;
  while (i < keys.length - 1 && f > keys[i]![0]) i++;
  const [a, x, y] = keys[i - 1]!;
  const [b, endX, endY] = keys[i]!;
  const t = Math.min(1, Math.max(0, (f - a) / (b - a)));
  out.x = x + (endX - x) * t;
  out.y = y + (endY - y) * t;
}

const leftRoll: Keys = [[37, 22], [50, 21], [65, 18], [80, 16], [103, 18], [116, 19], [121, 18]];
const rightRoll: Keys = [[38, -25], [53, -21], [78, -20], [100, -21], [110, -22], [118, -23], [121, -21]];
const leftUnit: Keys = [[37, 6.1], [50, 6.27], [70, 6.42], [94, 6.56], [108, 6.78], [118, 7.36], [121, 7.8]];
const rightUnit: Keys = [[38, 5.52], [55, 5.78], [80, 6], [105, 6.22], [115, 6.58], [118, 6.85], [121, 7.42]];
const shake: PointKeys = [[107, 0, 0], [108, 1.8, 0], [109, 1.2, 0], [111, -1.5, -3], [113, -2.1, -1],
  [115, -2.6, 1], [116, -3, 2], [117, -2, 1], [118, -.8, 2], [120, -.3, 3], [121, -2, 4]];

export function createShot(stageWidth: number, stageHeight: number) {
  const unit = Math.min(stageWidth / 640, stageHeight / 360);
  const w = stageWidth / unit;
  const h = stageHeight / unit;
  const extra = h - 360;
  // 窄幅将前景向下移、两名后排留在上方，前景的颈部和名牌一起变焦。
  const frontScale = 1 + Math.min(.79, extra / 760);
  const backScale = 1 + Math.min(.075, extra / 3600);
  const point = () => ({ x: 0, y: 0 });
  const flank = () => ({ head: point(), hand: point(), tip: point(), unit: 0, roll: 0 });
  const left = flank();
  const right = flank();
  const rivals = [left, right];
  const cameraOffset = point();
  const front = { x: 0, top: 0, width: 0, chin: 0 };
  const label = { x: 0, y: 0, width: 0, opacity: 0 };
  const state = { w, h, unit, left, right, front, cameraOffset, label, frame: 0, lines: false, visible: false };

  function align(p: Point, side: number, scale: number) {
    const anchor = 320 + 170 * side;
    p.x = anchor + (p.x - anchor) * scale - 10 * side * (scale - 1) / .075 + (w - 640) / 2;
    p.y = 132 + (p.y - 132) * scale + extra * .27;
  }
  function sample(frame: number, count: boolean) {
    const f = Math.max(0, Math.min(SEGMENTS.outEnd + 1, frame));
    state.frame = f;
    state.visible = f >= SEGMENTS.inStart - .5 && f < EVENTS.clear - .5;
    state.lines = f >= EVENTS.lines - .5 && state.visible;
    pointAt(cameraOffset, shake, f);
    front.x = w / 2 + (lerpKeys(frontX, f) - 320) * frontScale;
    front.chin = h - (360 - lerpKeys(chin, f)) * frontScale;
    front.top = front.chin - (lerpKeys(chin, f) - lerpKeys(top, f)) * frontScale;
    front.width = lerpKeys(width, f) * frontScale;
    label.x = w / 2 - 3 * frontScale + cameraOffset.x;
    label.y = h - (360 - lerpKeys(nameTop, f)) * frontScale;
    label.width = lerpKeys(nameWidth, f) * frontScale;
    label.opacity = count ? 1 : lerpKeys(nameLevel, f) ** 2.2;

    pointAt(left.head, leftHead, f);
    pointAt(right.head, rightHead, f);
    // 额带以下约四个皮肤像素是头部中心，视线再低约半个像素。
    left.head.y -= 4;
    right.head.y -= 4;
    pointAt(left.hand, swordHand, f);
    pointAt(left.tip, swordTip, f);
    pointAt(right.hand, tridentHand, f);
    pointAt(right.tip, tridentTip, f);
    for (const actor of rivals) {
      const side = actor === left ? -1 : 1;
      align(actor.head, side, backScale);
      align(actor.hand, side, backScale);
      align(actor.tip, side, backScale);
    }
    left.roll = lerpKeys(leftRoll, f);
    right.roll = lerpKeys(rightRoll, f);
    left.unit = lerpKeys(leftUnit, f) * backScale;
    right.unit = lerpKeys(rightUnit, f) * backScale;
    return state;
  }
  return { state, sample };
}

export type Shot = ReturnType<typeof createShot>['state'];
