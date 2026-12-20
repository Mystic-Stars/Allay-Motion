import { lerpKeys } from '../../_lib/src/ref-track';

// C184 全幅修复工位：按参考片 347（1280×720、60 fps、234 帧）的帧号量，坐标换成 1920×1080 的像素，原点在画面中心、y 向下。
// 导出的第 n 帧就是参考片的第 n 帧。
export const SEG = { inStart: 1, inEnd: 29, outStart: 197, outEnd: 232 };

/** 锤子可见宽约 188.5 个 720p 像素，沿木柄量得每阶约 12.56。 */
export const HAMMER = { x: -528.5, y: -188.5, px: 18.84 };
/** 标题保持原字距，纵向拉至参考片的 52 像素字高。 */
export const TITLE = { x: -266, y: -300, size: 9.72 };
/** 名字栏：深色外框左上角、尺寸、边宽；名字左边、中线、字号 */
export const FIELD = { x: -273.5, y: -207.9, w: 1027.5, h: 142.2, edge: 6, textX: -238.5, textY: -135, size: 8.75 };
/** 720p 的格子外宽约 114，深边和白边各宽 6–7。物品与角标共享格心。 */
export const SLOT = 161;
export const EDGE = 10;
export const SLOTS = [{ x: -585, y: 37 }, { x: -123, y: 37 }, { x: 424.5, y: 37 }];
export const slotCenter = (i: number) => ({ x: SLOTS[i]!.x + 85, y: SLOTS[i]!.y + 86 });
/** 胸甲占图标的 14 列，720p 亮面约 92 像素宽。 */
export const ITEM = 158;
// 第 170 帧的耐久底条在 720p 占 x=272–339、y=477–486，数量字右沿在 x=658。
// 两者以格心为原点，比例独立于图标的透明留边。
export const BAR = { x: -52, y: 52.5, width: 102, height: 15, lip: 1 };
export const COUNT = { right: 75, y: 39, size: 8.1 };
export const PLUS = { x: -269, y: 127, len: 121.5, thick: 28 };
export const ARROW = { x0: 132.8, x1: 264, y: 127.5, thick: 28, headCols: 8, col: 9.375, unit: 9.4 };

/** 背景连同界面从画面下面推上来（第 2–29 帧），退场第 198–231 帧往下退出 */
export function offsetAt(f: number) {
  return 3 * lerpKeys([
    // 左边 32 列扣掉空棋盘后积分求上沿。第 1 帧全空，第 2 帧快门内移动约 18 像素。
    [1.5, 360], [1.75, 259], [2, 249.5], [3, 216.4], [4, 189.5], [5, 167.1], [6, 147.6], [7, 130.4], [8, 115.3], [9, 101.9],
    [10, 89.9], [11, 79], [12, 69.3], [13, 60.4], [14, 52.3], [15, 45.2], [16, 38.7], [17, 32.9], [18, 27.7], [19, 22.9],
    [20, 18.8], [21, 15.1], [22, 11.9], [23, 9], [24, 6.6], [25, 4.5], [26, 2.9], [27, 1.5], [28, .45], [28.75, 0],
    [197.25, 0], [198, .5], [199, 1.35], [200, 2.4], [201, 3.65], [202, 5.2], [203, 7], [204, 9], [205, 11.3], [206, 13.9],
    [207, 16.8], [208, 20], [209, 23.55], [210, 27.45], [211, 31.75], [212, 36.3], [213, 41.45], [214, 47.05], [215, 53.1],
    [216, 59.8], [217, 66.9], [218, 74.8], [219, 83.35], [220, 92.6], [221, 103], [222, 114.2], [223, 126.6], [224, 140.4],
    [225, 155.75], [226, 173.3], [227, 193.2], [228, 216.7], [229, 245.3], [230, 284.1], [230.25, 295.5],
    // 末段加速。第 231 帧底部约一半覆盖，关闭动态模糊时已经退完。
    [230.75, 327], [230.875, 340], [230.9375, 348], [230.97, 360],
  ], f);
}

/** 物品弹进格子：从 0.12 长到 1.05 再回 1（三格共用，参考片逐帧量像素数） */
export function popAt(f: number, frame: number, start: number) {
  return frame + 1e-6 < start ? 0 : lerpKeys([[0, 0.12], [1, 0.28], [2, 0.46], [3, 0.64], [4, 0.79], [5, 0.93], [6, 1.02], [7, 1.05], [8, 1.045], [10, 1.03], [12, 1.012], [13, 1]], f - start);
}
/** 受损的工具、修补料、修好的工具弹进来的帧 */
export const POP_START = [34, 83, 131];

/** 修好后的耐久：不低于修前（修复不会倒扣耐久） */
export function repairedOf(before: number, after: number) {
  const b = Math.min(100, Math.max(0, before));
  return Math.min(100, Math.max(b, after));
}
/**
 * 原版的耐久条（物品像素）：耐久满时不画；否则黑底 13 × 2，上面一行彩色，长度 round(13 × 耐久)，
 * 颜色的色相 = 耐久 / 3（红 → 绿），饱和度、明度都是 1
 */
export function durabilityBar(pct: number) {
  const k = Math.min(1, Math.max(0, pct / 100));
  if (k >= 1) return null;
  return { width: Math.round(13 * k), hue: k / 3 };
}
// 第 48–196 帧的条面始终偏暗。保留耐久对应的色相变化，再加上木色底光。
export function barTint(hue: number) {
  const rgb = Number.parseInt(hsvHex(hue).slice(1), 16);
  const channel = (v: number, base: number, gain: number) => Math.round(base + v * gain).toString(16).padStart(2, '0');
  return '#' + channel(rgb >> 16, 46, .32) + channel((rgb >> 8) & 255, 36, .53) + channel(rgb & 255, 49, .32);
}
export function hsvHex(h: number) {
  const f = (n: number) => {
    const k = (n + h * 6) % 6;
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return '#' + [f(5), f(3), f(1)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** 声音：受损的工具、修补料放进来；修好的工具出现 */
export const CUES = { tool: POP_START[0]!, material: POP_START[1]!, result: POP_START[2]! };

/** 自绘锤头的受光边和背光边分开。握柄的高光沿斜线隔格出现。 */
export const HAMMER_INK = {
  K: '#414141', S: '#151515', W: '#FFFFFF', L: '#D8D8D8',
  B: '#644E1D', H: '#83672A', D: '#473315', O: '#24190A',
};
export const HAMMER_ART = [
  '.......K.......',
  '......KWK......',
  '.....KWWLKD....',
  '....KWWWWLKB...',
  '.....SLWWWLKO..',
  '......SWWWWLK..',
  '.......DWWWWLK.',
  '......DHOWWWWWS',
  '.....DBO.SLWWS.',
  '....DHO...SWS..',
  '...DBO.....S...',
  '..DHO..........',
  '.DBO...........',
  'DHO............',
  'BO.............',
];

// 各自的原版图标在纹理内的留白并不对称。格心、耐久和数量的锚点保持独立。
export const ICONS = [
  { dx: -1, dy: 3.75, scale: 1.008 },
  { dx: 0, dy: 4.25, scale: 1.008 },
  { dx: -.5, dy: 3, scale: 1.013 },
] as const;

export function armorLight(age: number) {
  return lerpKeys([[0, .035], [16, .045], [35, .105], [44, .14], [55, .09], [70, .052], [87, .038], [104, .06], [124, .087], [143, .033], [160, .05]], age);
}
