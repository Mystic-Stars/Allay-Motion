import type { SetupContext } from '@allay/template-sdk';
import { anchorTopLeft, fitScale, type Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { lerpKeys } from '../../_lib/src/ref-track';

// 原片 F0…221 含两个端点。末端余量占最后一个间隔，故退场轨迹映射到 F220。
export const SEG = { inStart: 1, inEnd: 48, outStart: 186, outEnd: 220 };
export const CUES = [
  { frame: 19, sound: 'inSound', volume: 'inVolume' },
  { frame: 125, sound: 'sound', volume: 'volume' },
  { frame: 211, sound: 'outSound', volume: 'outVolume' },
] as const;

// 以 F97 为零点，在 640×360 的左侧竖带拟合面板纵向位移。首尾的外推点让阴影也完全出画。
const slide = [
  [1, 345], [2, 313.6], [3, 288.5], [4, 265.5], [5, 245.5], [6, 228.5], [7, 212.5],
  [8, 198.5], [9, 185.6], [10, 173.5], [11, 162.5], [12, 152.6], [14, 134.4],
  [15, 125.7], [17, 110.5], [19, 97.3], [20, 90.7], [22, 79.5], [24, 69.4],
  [25, 64.5], [27, 55.8], [28, 51.7], [30, 44.4], [32, 37.7], [34, 31.7],
  [36, 26.6], [38, 21.9], [40, 17.7], [42, 14.2], [44, 11], [46, 8.3],
  [48, 6], [50, 4.1], [52, 2.6], [54, 1.4], [56, .7], [58, .2], [60, 0],
  [185, 0], [186, .4], [187, .8], [188, 1.8], [190, 4.4], [192, 8.4],
  [193, 10.8], [194, 13.7], [196, 20.6], [197, 24.5], [199, 34.6], [200, 40.4],
  [202, 53.4], [203, 60.6], [204, 69.5], [205, 78.6], [206, 89.5], [207, 100.5],
  [208, 113.5], [209, 127.5], [210, 142.5], [211, 160.5], [212, 179.5], [213, 201.5],
  [214, 225.5], [215, 252.5], [216, 283.5], [217, 316.6], [218, 354],
] as const;

// 头像窗两条黑色竖边的间距，相对 F70 的倍率。中心在画幅中心，放大也会使窗口上移。
const zoom = [
  [92, 1], [95, 1.002], [97, 1.005], [98, 1.006], [100, 1.011], [102, 1.020],
  [103, 1.029], [104, 1.038], [105, 1.052], [106, 1.069], [107, 1.091], [108, 1.121],
  [109, 1.161], [110, 1.210], [111, 1.250], [112, 1.280], [113, 1.303], [114, 1.319],
  [115, 1.333], [116, 1.342], [117, 1.350], [118, 1.355], [120, 1.362], [122, 1.366],
  [125, 1.368], [129, 1.370], [178, 1.370], [184, 1.368], [188, 1.365], [190, 1.359],
  [191, 1.355], [192, 1.348], [193, 1.340], [194, 1.328], [195, 1.312], [196, 1.288],
  [197, 1.258], [198, 1.213], [199, 1.158], [200, 1.113], [201, 1.082], [202, 1.058],
  [203, 1.042], [204, 1.031], [205, 1.021], [206, 1.016], [208, 1.008], [212, 1.001], [214, 1],
] as const;

// 下面的轨迹都在原始 1920×1080 布局中。滑块和指针相差固定的 66 个单位。
const sliderLeft = [
  [52, 741], [53, 761], [54, 780], [55, 798], [56, 813], [57, 827], [58, 839],
  [60, 861], [62, 879], [64, 893], [66, 905], [68, 915], [70, 921], [72, 928],
  [75, 936], [79, 943], [83, 947], [89, 951], [97, 953], [111, 955],
] as const;

// 追踪每排头像的上下缘，折算成目标排的中心。五排一起向下卷，分隔线不跟着卷。
const selectedY = [
  [47, 0], [48, -6], [49, -8], [50, 2], [51, 95], [52, 135], [53, 170],
  [54, 206], [55, 238], [56, 268], [57, 294], [58, 315], [59, 334], [60, 350],
  [61, 365], [62, 379], [63, 390], [64, 400], [65, 409], [66, 417], [67, 424],
  [68, 431], [69, 437], [70, 443], [71, 448], [72, 452], [74, 458], [76, 464],
  [79, 470], [82, 474], [87, 479], [92, 481], [99, 483], [111, 485],
] as const;

// F137 是大过冲，F147 先缩到目标以下，F156 还有一次小过冲。
const recruitSize = [
  [121, 0], [122, .064], [123, .147], [125, .324], [127, .510], [128, .606],
  [130, .746], [132, .905], [133, .993], [135, 1.219], [136, 1.287], [137, 1.316],
  [138, 1.30], [139, 1.25], [141, 1.11], [143, .99], [145, .902], [147, .875],
  [149, .895], [151, .935], [154, 1.008], [157, 1.046], [159, 1.036], [163, .995],
  [166, .979], [170, .993], [174, 1.007], [180, 1],
] as const;

export const ROW_GAP = 121.5;
export const FACE = 97.2;
export const WINDOW_Y = 486.5;
export const WINDOW_HEIGHT = 129.6;
export const FINAL_ROW = 4;

export function slotX(index: number, members: number) {
  return 954.6 + (index - (members - 1) / 2) * 129.6;
}

export function skinKey(row: number, index: number, members: number) {
  if (row < FINAL_ROW) return `row${row + 1}Skin${index + 1}`;
  return index === members - 1 ? 'priorSkin' : `skin${index + 1}`;
}

export function placement({ stage, params }: Pick<SetupContext, 'stage' | 'params'>) {
  const margin = num(params.margin, 48);
  const desired = Math.min(stage.width / 1920, stage.height / 1080) * num(params.scale, 1);
  // 峰值外框 [137,1775] × [86,951]，留出阴影和原片上下略不对称的空隙。
  const width = 1696;
  const height = 952;
  const scale = fitScale(stage, desired, width, height, margin);
  const anchor = str(params.anchor, 'center') as Anchor;
  const at = anchorTopLeft(stage, anchor, width * scale, height * scale, margin);
  const x = at.x + width * scale / 2 - stage.width / 2;
  const y = stage.height / 2 - at.y - height * scale / 2;
  // 竖屏及上方停靠时仍需从画外入场，横版默认参数保留原片位移。
  const travel = (stage.height / 2 + y + 495 * scale) / 345;
  return { x, y, scale, travel };
}

export function pose(f: number, ease: (progress: number) => number, exposureFrame = f) {
  // 自定义缓动只改变铺满之前的进度。先后两张脸的交接与回弹峰值固定，避免缓入过慢留下空洞。
  const phase = (f - 121) / 12;
  const rise = phase > 0 && phase < 1 ? 121 + 12 * Math.min(1, Math.max(0, ease(phase))) : f;
  return {
    offset: lerpKeys(slide, f),
    zoom: lerpKeys(zoom, f),
    slider: lerpKeys(sliderLeft, f),
    selectedY: lerpKeys(selectedY, f),
    // 窗口内的位移按子帧算，切换则和输出帧中心同步，变速后也不会混出两组数字。
    recruit: exposureFrame < 122 - 1e-7 ? 0 : lerpKeys(recruitSize, rise),
    joined: exposureFrame >= 133 - 1e-7,
    countFrame: Math.min(79, Math.max(51, Math.floor(exposureFrame + 1e-7))),
  };
}

// 默认头颅保留本身的纹理，用环境反光区分席位。旧头像和导入的皮肤不加分色光。
const lights: Record<string, readonly [string, number]> = {
  row1Skin1: ['#FFAADD', .34], row1Skin2: ['#9FC276', .09], row1Skin3: ['#FFB514', .27],
  row1Skin4: ['#FFBE92', .095], row1Skin5: ['#7DFF99', .17],
  skin1: ['#FFF594', .30], skin2: ['#FF9F49', .36], skin3: ['#6081BA', .085],
  skin4: ['#D41036', .105], memberSkin: ['#FFF7C0', .4],
};

export function portraitLight(key: string, imported: boolean) {
  return imported ? undefined : lights[key];
}
