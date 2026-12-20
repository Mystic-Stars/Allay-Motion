import { lerpKeys } from '../../_lib/src/ref-track';

// C115 环台装配：按参考片 207（60 fps、298 帧）的帧号量。世界单位是一个方块边长，工作台占 x、z ∈ [-0.5, 0.5]、y ∈ [0, 1]。
export const SEG = { inStart: 1, inEnd: 16, outStart: 278, outEnd: 296 };

/** 透视的垂直视角（度，16:9 下；用台面四角拟合出来的） */
export const FOV = 35;

/** 平滑插值（Catmull-Rom，两端夹住）：镜头的几组关键值都用它，转折处不出折角 */
export function smoothKeys(keys: readonly (readonly [number, number])[], f: number) {
  const n = keys.length;
  if (f <= keys[0]![0]) return keys[0]![1];
  if (f >= keys[n - 1]![0]) return keys[n - 1]![1];
  let i = 0;
  while (i < n - 2 && f > keys[i + 1]![0]) i++;
  const [x1, y1] = keys[i]!, [x2, y2] = keys[i + 1]!;
  const y0 = i > 0 ? keys[i - 1]![1] : y1, y3 = i + 2 < n ? keys[i + 2]![1] : y2;
  const x0 = i > 0 ? keys[i - 1]![0] : x1 - 1, x3 = i + 2 < n ? keys[i + 2]![0] : x2 + 1;
  const h = x2 - x1, u = (f - x1) / h;
  // 非均匀间隔的切线：按相邻两段的斜率加权
  const m1 = ((y2 - y0) / (x2 - x0)) * h, m2 = ((y3 - y1) / (x3 - x1)) * h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * y2 + (u3 - u2) * m2;
}

/**
 * 镜头：绕注视点的方位角（度，从 +z 向 +x）、仰角（度）、到注视点的距离，注视点 (tx, 1, tz)。
 * 参考片第 10、30、60、100、140、180、230、275 帧台面四角拟合（35° 视角，在 640 宽画面量角点，再拟合横滚）。
 * 开场一路推近、往左转；放料后到合成前几乎不动；合成后（第 112 帧起）抬高俯角、再推近一点，第 180 帧后缓慢回落。
 */
const CAM: [number, number, number, number, number, number, number][] = [
  // 帧、方位角、仰角、距离、注视点 x/z、横滚角。前段左角更低，不能只靠方位角拟合。
  [1, 49.2, 26.8, 2.81, 0.57, 0.66, -3.7],
  [10, 47.95, 26.46, 2.646, 0.47, 0.57, -3.96],
  [30, 42.97, 24.57, 2.252, 0.218, 0.367, -4.49],
  [60, 30.44, 23.14, 1.85, -0.021, 0.023, -1.19],
  [100, 29.02, 23.69, 1.763, -0.031, 0.025, -0.07],
  [112, 28.91, 24.12, 1.735, -0.029, 0.033, 0.08],
  [140, 28.84, 31.18, 1.549, -0.013, 0.105, 0.35],
  [180, 29.48, 35.13, 1.452, 0.003, 0.144, -0.53],
  [230, 29.16, 34.76, 1.436, 0.014, 0.128, -0.3],
  [275, 28.74, 34.41, 1.457, 0.012, 0.105, -0.42],
  [296, 28.6, 34.25, 1.464, 0.012, 0.094, -0.46],
];
export function cameraAt(f: number) {
  const k = (j: number) => smoothKeys(CAM.map((c) => [c[0], c[j]!] as const), f);
  return { azimuth: k(1), elevation: k(2), distance: k(3), tx: k(4), tz: k(5), roll: k(6) };
}

/** 九格在台面上的中心（格序按行：第 1 行在 −z 一侧，从 −x 到 +x） */
// 第 52 帧用镜头反投影，左列的三个格心约为 (318,143)、(286,161)、(248,181)。
const COLUMN_X = [-0.167, 0.018, 0.228];
const ROW_Z = [-0.204, 0.011, 0.23];
export function cellCenter(k: number) {
  return { x: COLUMN_X[k % 3]!, z: ROW_Z[Math.floor(k / 3)]! };
}

/** 原料放上台面的先后（格号）和帧：参考片左列由前向后，前排两根棒与四张薄片交错出现 */
export const PLACE_ORDER = [6, 3, 0, 7, 4, 1, 8, 5, 2];
export const PLACE_START = [15, 19, 24, 28, 30, 32, 38, 39, 44];
/** 一件原料落上台面的大小：近列先小后大，远列最后落定 */
export function placePopAt(f: number, frame: number, start: number) {
  if (frame + 1e-6 < start) return 0;
  const age = f - start;
  if (start <= 24) return lerpKeys([[0, .1], [2, .27], [5, .49], [10, .68], [16, .84], [23, 1]], age);
  return lerpKeys([[0, .09], [2, .31], [5, .63], [9, .86], [14, 1]], age);
}

/** f119 轻收，f125 中心已出现成品，f127 仍有残余原料，f128 只剩成品。 */
export const MERGE = { start: 117, end: 128 };
export function mergeAt(f: number) {
  return lerpKeys([[MERGE.start, 0], [119, 0.05], [121, 0.14], [123, 0.29], [125, 0.53], [127, 0.86], [MERGE.end, 1]], f);
}
export const RESULT_FROM = 125;
export function resultAt(f: number, frame: number) {
  return frame + 1e-6 < RESULT_FROM ? 0 : lerpKeys([[RESULT_FROM, 0.16], [126, 0.31], [127, 0.48], [129, 0.76], [132, 0.96], [135, 1.02], [138, 1]], f);
}
/** 光先在中心亮起，推到台面外沿时已开始衰减。 */
export function ringAt(f: number) {
  const age = f - RESULT_FROM;
  return {
    radius: lerpKeys([[0, 0], [3, 0.09], [6, 0.23], [10, 0.34], [14, 0.41], [18, 0.48], [22, 0.53]], age),
    glow: lerpKeys([[1, 0], [3, 0.45], [5, 1], [10, 0.94], [14, 0.78], [18, 0.28], [22, 0]], age),
  };
}

/** 亮芯外角反投影到台面的坐标（每方块 16 格）。相机回落时高光向前沿滑动。 */
export function glintAt(f: number) {
  return {
    x: smoothKeys([[140, 7], [180, 6.82], [200, 6.91], [230, 6.96], [276, 7.09], [291, 7.08]], f),
    z: smoothKeys([[140, 7], [180, 7.14], [200, 7.34], [230, 7.69], [276, 7.73], [291, 7.67]], f),
  };
}

/** 台脚的金色反光随镜头靠近退到画外，台后的紫色环境光随标题展开。 */
export function lightAt(f: number) {
  return {
    pool: Math.max(0, lerpKeys([[10, 1], [18, .72], [30, .12], [43, 0]], f)),
    spill: lerpKeys([[15, 0], [30, .08], [60, .2], [112, .2], [140, .69], [180, 1]], f),
    violet: lerpKeys([[128, 0], [140, .09], [155, .46], [180, .9], [210, 1]], f),
  };
}

/** 第一个字 f128 露一点，f140 接近原大；其余字依次跟上。 */
export function letterAt(f: number, i: number) {
  return lerpKeys([[-1, 0], [0, 0.07], [3, 0.27], [6, 0.54], [10, 0.88], [14, 1.05], [18, 1]], f - 128 - 3 * i);
}
/** 字框中心和高度均用画面比例。小写字的墨高另在排版时补偿。 */
export function titleAt(f: number) {
  return {
    x: lerpKeys([[128, 0.525], [140, 0.516], [180, 0.5], [230, 0.49], [280, 0.484]], f),
    y: lerpKeys([[128, 0.33], [140, 0.276], [155, 0.217], [180, 0.186], [230, 0.177]], f),
    height: lerpKeys([[128, 0.188], [180, 0.187], [230, 0.189]], f),
  };
}

/** 同一亮度门限扫过台面和砖地。进场先露黄色光池，退场最后才抹去亮角。 */
export function assembleAt(f: number) {
  return lerpKeys([[1, 0], [2, 0.17], [3, 0.28], [4, 0.49], [5, 0.64], [6, 0.765], [8, 0.895], [10, 0.95], [14, 1]], f);
}
export function shatterAt(f: number) {
  return lerpKeys([[277, 0], [280, 0.025], [282, 0.055], [284, 0.12], [286, 0.252], [288, 0.396], [289, 0.503], [290, 0.6], [291, 0.75], [291.7, 1]], f);
}
export function floorFadeAt(f: number) {
  return lerpKeys([[276, 0], [280, 0.06], [282, 0.12], [284, 0.21], [286, 0.31], [288, 0.42], [290, 0.65], [291, 0.83], [291.7, 1]], f);
}
// 顶部中央的雾比两侧早显、晚退。只在灰底未铺满时补足局部遮盖。
export function mistAt(f: number) {
  return lerpKeys([[4, 0], [8, .1], [10, .15], [12, .38], [14, .58], [15, 0],
    [276, 0], [280, .54], [282, .64], [284, .34], [286, .22], [288, .13], [290, .025], [291, 0]], f);
}
export function overlayAt(f: number) {
  return {
    backdrop: lerpKeys([[6, 0], [9, 0.04], [10, 0.08], [12, 0.697], [14, 0.93], [15, 1], [276, 1], [280, 0.32], [282, 0.08], [284, 0]], f),
    title: lerpKeys([[285, 1], [288, 0.92], [290, 0.74], [291, 0.2], [291.7, 0]], f),
    product: lerpKeys([[285, 1], [288, 0.86], [290, 0.53], [291, 0.13], [291.7, 0]], f),
  };
}

/** 声音：原料一件件落下时轻响；成品出现时一声；进出各一声 */
export const CUES = { enter: 2, result: RESULT_FROM, exit: 280 };

// 台面反投影得到的镐柄轴线。原版图标长轴是左下到右上，绕 X 放平后再沿台面旋转。
const modelX = .568, modelY = .86, turn = 93;
// 按真实模型两个局部轴定标，size 和 yaw 仍描述对角线方向的柄长及朝向。
export const PICK = {
  x: .015, z: .076, modelX, modelY, turn, thickness: .53,
  size: Math.hypot(modelX, modelY) * Math.SQRT1_2,
  yaw: turn + Math.atan2(modelY, modelX) * 180 / Math.PI - 45,
};

// 镐头与柄端接收两道不同的光。f180 低谷之后再增强，光心始终贴着工具。
export function metalAt(f: number) {
  const amount = lerpKeys([[125, 0], [132, .71], [142, .9], [154, .79], [180, .48],
    [210, .65], [240, .92], [265, 1], [285, 1]], f);
  return {
    amount, shadow: .64 * (1 - lerpKeys([[278, 0], [285, .2], [288, .8], [290, 1]], f)),
    base: 1.037, reflected: 1.002, handle: 1.061,
  };
}
export const SHEET_SIZE = .246;
