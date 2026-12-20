import { lerpKeys } from '../../_lib/src/ref-track';

// 首尾各留一个快门余量，最后一帧是 327，参考轨迹在 326 结束。
export const SEG = { inStart: 1, inEnd: 23, outStart: 286, outEnd: 326 };
export const CUES = [11, 212, 297] as const;

// 横向位移取每一格左右立边的中点，单位为 640 宽画面上的像素。
// 三次 Hermite 插值，三列分别为参考帧、剩余位移、帧速度。
const travel = [
  [6, 1491.5, -1.475], [9, 1485.83, -1.94], [11, 1481.74, -2.315],
  [15, 1470.06, -3.56], [21, 1441.89, -6.015], [27, 1395.74, -9.635],
  [32, 1337.52, -13.925], [37, 1254.61, -19.39], [41, 1168.2, -23.63],
  [45, 1068.12, -25.91], [49, 964.68, -25.35], [54, 844.88, -22.335],
  [60, 723.36, -18.3], [67, 609.23, -14.53], [76, 494.55, -11.175],
  [86, 396.04, -8.68], [99, 298.27, -6.5], [113, 218.97, -4.92],
  [130, 147.39, -3.58], [150, 87.75, -2.45], [170, 47.21, -1.64],
  [190, 21.01, -1.005], [212, 5.07, -0.46], [235, 0, 0],
] as const;

function displacement(f: number) {
  if (f <= travel[0][0]) return travel[0][1];
  for (let i = 1; i < travel.length; i++) {
    const [end, b, vb] = travel[i]!;
    if (f > end) continue;
    const [start, a, va] = travel[i - 1]!;
    const t = (f - start) / (end - start);
    const tangent = (1 - t) * va - t * vb;
    return a + (b - a) * t * t * (3 - 2 * t) + (end - start) * t * (1 - t) * tangent;
  }
  return 0;
}

// 第一组的留白比后两组宽。翻转整条行进路线，队名与每组的四个座次仍朝右读。
export const teamOffsets = [-4480 / 3, -2960 / 3, -1480 / 3, 0, 495] as const;

export function teamX(index: number, right: boolean, gap: number) {
  const offset = teamOffsets[index]! + (index - 3) * 4 * (gap - 12);
  return right ? -offset : offset;
}

const curtain = [
  [2, 366], [3, 358.9], [4, 349.4], [5, 335.3], [6, 313.2], [7, 281.2],
  [8, 239.3], [9, 196.4], [10, 158.2], [11, 130.1], [12, 103.8], [13, 82],
  [14, 63.6], [15, 47.2], [16, 32.9], [17, 20.3], [18, 9.1], [19, -0.8],
  [20, -10], [21, -18.3], [22, -25.7], [23, -32.8], [24, -39],
] as const;
const exit = [
  [285, 0], [286, 0.23], [287, 1.15], [288, 3.75], [289, 8.55], [290, 15.6],
  [291, 25.9], [292, 40.2], [293, 59.5], [294, 86.2], [295, 123],
  [296, 174.4], [297, 243.5], [298, 318.7], [299, 394],
] as const;

// 新头像在旧头像上方长大，到达原尺寸后过冲、回缩，再小幅回弹。
const newFace = [
  [200, 0], [201, 1.1], [203, 3.8], [205, 8], [207, 14.4], [208, 19],
  [209, 26], [210, 35.5], [211, 48.5], [212, 55.5], [213, 61.7], [214, 66],
  [215, 69], [216, 70], [217, 69], [218, 66.5], [220, 60.6], [222, 55.4],
  [224, 51], [226, 49.7], [228, 50.4], [231, 53.8], [235, 56.5], [240, 55.5],
] as const;

export function pose(f: number, right = false, gap = 12, rosterFrame = f) {
  // 消除分段时钟回算整数帧时的浮点尾差，避免在交接点多露一层。
  const nearest = Math.round(rosterFrame);
  const sample = Math.abs(rosterFrame - nearest) < 1e-8 ? nearest : rosterFrame;
  const x = displacement(sample) * teamX(0, right, gap) / teamOffsets[0];
  const fall = lerpKeys(exit, f);
  return {
    x,
    step: 340 / 3 + gap - 12,
    top: f < SEG.outStart - 1 ? lerpKeys(curtain, f) : fall,
    curve: lerpKeys([[5, 37], [8, 38], [10, 36], [11, 33], [15, 30.5], [23, 29.8], [25, 0]], f),
    skew: lerpKeys([[5, -4.7], [9, -4], [13, -2.3], [19, -1.45], [23, -1.65], [25, 0]], f),
    fall,
    joined: sample >= CUES[1],
    diameter: lerpKeys(newFace, sample),
  };
}

// 仅记录各席位的整体色调。保留资源栈的人脸、帽层与纹理，不生成自定义皮肤。
const portraitTones = [
  [0x773022, 0x68533c, 0x526f81, 0x0d110d],
  [0xab9a24, 0xe9be9f, 0x4e4947, 0x1d1d1c],
  [0x423735, 0x522c21, 0x1d1c1d, 0x19259f],
  [0xe99951, 0x505259],
] as const;

export function portraitTone(team: number, seat: number, newcomer = false) {
  return newcomer ? 0xf6b400 : portraitTones[team]?.[seat] ?? null;
}

export const TITLE_CENTER = { x: 0.95, y: 104.35 };
