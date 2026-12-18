// C147 格框崩落的轨迹（docs/templates/frame-collapse.md）。按参考片 227 的帧号量（60 fps，186 帧；和第 0 帧做差找连通块、
// 逐行逐列数像素，仓库外 scratchpad 的 blobs.py、scan.py）。坐标是参考片像素（1920 × 1080，y 向下）。
// 一块浅灰的像素画盖板在正中弹出来（第 1–10 帧），第 24 帧起照挖方块的样子一级级裂开、一边裂一边胀、左右晃；
// 第 79 帧碎成一块块往外掉，露出底下的物品格（格里一件物品），停住；第 170 帧起物品格先胀一下再缩没（第 182 帧）。
import type { BevelFrame } from '../../_lib/src/slot-row';
import type { Keys, RefSegments } from '../../_lib/src/ref-track';

export const SEG: RefSegments = { inStart: 0.5, inEnd: 110, outStart: 170, outEnd: 182.5 };

/** 一个格框像素多少参考片像素（盖板 30 格宽约 460 像素，物品格 32 格宽约 490 像素） */
export const UNIT = 15.3;

/** 盖板：黑描边切角、一圈浅色上左边、深色下右边，中间浅灰 */
export const COVER_FRAME: BevelFrame = {
  size: 30,
  outline: '#000000',
  round: true,
  rings: [{ w: 1, tl: '#EDEDED', br: '#4F4F4F' }],
  fill: '#CDCDCD',
};

/** 物品格：黑描边切角、两格白 / 深灰斜面、三格浅灰、一格凹进去的深灰 / 白斜面，中间是格底 */
export const SLOT_FRAME: BevelFrame = {
  size: 32,
  outline: '#000000',
  round: true,
  rings: [
    { w: 2, tl: '#FDFDFD', br: '#565656' },
    { w: 3, tl: '#D3D3D3', br: '#D3D3D3' },
    { w: 1, tl: '#474747', br: '#F4F4F4' },
  ],
  fill: '#8E8E8E',
};

/** 格里的物品边长（格框像素；胸甲 14 格宽约 224 像素） */
export const ITEM_SIZE = 17;

/** 盖板、物品格的中心 */
export const COVER_AT: readonly [number, number] = [963, 535];
export const SLOT_AT: readonly [number, number] = [957, 539];

/** 盖板的缩放：第 1–10 帧弹出来（第 7–8 帧 1.05 倍），裂开时慢慢胀到 1.12 倍 */
export const COVER_S: Keys = [
  [0.5, 0],
  [1, 0.27],
  [2, 0.72],
  [3, 0.88],
  [4, 0.97],
  [5, 1.01],
  [7, 1.05],
  [8, 1.05],
  [9, 1.01],
  [10, 1],
  [40, 1.017],
  [48, 1.033],
  [52, 1.067],
  [56, 1.083],
  [64, 1.1],
  [72, 1.117],
  [79, 1.12],
];

/** 盖板左右晃：第 40 帧起，振幅（度）随帧号涨到第 72 帧的 3 度，周期 14 帧 */
export const WOBBLE = { start: 40, full: 72, degrees: 3, period: 14 };

/**
 * 裂纹：第 0…9 级各从第几帧起（参考片逐帧数盖板里深色像素的个数，每级一跳：第 24、36、42、46、50、54、59、63、67、73 帧；
 * 头一级停得最久，后面大约每 4 帧一级）。
 */
export const CRACK_FRAMES = [24, 36, 42, 46, 50, 54, 59, 63, 67, 73] as const;

/** 参考片帧号换成第几级裂纹（第 0 级之前是 −1，不画） */
export function crackStage(f: number): number {
  let stage = -1;
  for (let i = 0; i < CRACK_FRAMES.length; i++) if (f >= CRACK_FRAMES[i]!) stage = i;
  return stage;
}

/** 物品格的缩放：碎开时在盖板底下 0.9 倍，弹到 1.04 倍再回到原大；退出时先胀一下再缩没 */
/**
 * 物品格的扫光：一道斜光（“/” 方向）从格子左上角扫到右下角（参考片第 126 帧左上角开始亮、第 142 帧扫到右下角，之后没了）。
 * from / to 是光带中心离开左上角、走出右下角的帧；halfWidth 是光带半宽（占对角“斜距”的比例）；amount 是相加的亮度。
 */
export const SLOT_SHINE = { from: 125, to: 147, halfWidth: 0.22, amount: 0.38 };

export const SLOT_S: Keys = [
  [79, 0.9],
  [83, 1.03],
  [86, 1.04],
  [92, 1],
  [170, 1],
  [172, 1.05],
  [176, 0.97],
  [180, 0.22],
  [182.5, 0],
];

/** 碎开：盖板切成 10 × 10 块（每块 3 × 3 个格框像素），时刻是参考片帧号，速度、重力是参考片像素 / 秒 */
export const SHATTER = {
  frame: 79,
  /** 假想的透视相机离盖板几格（一格 = 盖板边长）：往镜头飞的碎块越飞越大 */
  cameraDistance: 6,
  /**
   * 原版规则之外改的：按位置取贴图、每块只取自己那格中间 1/4（参考片的碎块是一块块纯色的浅灰、深灰方片，不带边框）、
   * 每边 5 块（参考片碎块比原版的 4 × 4 × 4 多）、边长 0.7 倍（参考片约盖板的 1/15）；速度、上抛、重力都比原版小
   * （参考片碎开后 5 帧碎块还在盖板 1.15 倍的范围里，之后才散开往下掉）；寿命 0.7 倍（参考片第 100 帧碎块基本没了）。
   */
  rules: { uv: 'position', uvWindow: 0.25, perAxis: 5, size: 0.7, speed: 0.15, lift: 0.04, gravity: 0.025, lifeScale: 0.7 } as const,
};

/** 格框下面的柔和投影（最浓处的不透明度、比格框大出几个格框像素、往右下偏几个格框像素） */
export const SHADOW = { opacity: 0.3, spread: 2, offset: 1 };
