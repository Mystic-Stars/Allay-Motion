import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 39, outStart: 190, outEnd: 223 };
export const CUES = [7, 39, 72, 190];
export const SPARKS = {
  count: 36, near: 125, far: 363, minLength: 2, maxLength: 29,
  lifetime: 36, speed: .021, width: 2.2, color: '#FFF9EB',
};

export function shot(f: number) {
  // 退场的运镜比进场略快，名册和皮肤显色另有各自的回程。
  const camera = lerpKeys([
    [0, 0], [110, 110], [135, 88], [150, 65], [160, 55], [170, 41],
    [175, 34], [180, 26], [185, 19], [190, 13.5], [191, 12], [194, 8], [197, 3], [199, 0], [201, 0],
  ], f);
  const spread = lerpKeys([
    [0, .74], [5, .789], [9, .824], [15, .863], [25, .906], [40, .949],
    [55, .975], [70, .988], [90, .997], [110, 1],
  ], camera);
  const scale = lerpKeys([[0, .778], [5, .818], [15, .87], [25, .92], [40, .959], [65, .991], [110, 1]], camera);
  const light = lerpKeys([[0, .4], [2, .75], [4, .97], [9, 1], [197, 1], [198, .91], [199, .75], [200, .42], [201, .02], [202, 0]], f);
  // 取中央面部亮部的 90 分位，在显示色空间内从 #181818 起算。
  const color = lerpKeys([
    [29, 0], [36, .031], [40, .05], [45, .095], [48, .172], [50, .29], [53, .48],
    [55, .615], [57, .76], [60, .846], [65, .937], [72, .978], [80, .991], [90, 1],
    [143, 1], [149, .973], [152, .963], [155, .882], [158, .76], [160, .606],
    [163, .303], [165, .163], [167, .09], [170, .058], [175, .018], [181, 0],
  ], f);
  const caption = lerpKeys([[45, 0], [50, .28], [55, .52], [62, .83], [70, 1], [147, 1], [155, .78], [160, .52], [166, 0]], f);
  const names = lerpKeys([[50, 0], [55, .18], [60, .36], [65, .55], [70, .73], [80, 1], [139, 1], [150, .68], [160, .17], [164, 0]], f);
  const barTop = lerpKeys([
    [48, 361], [49, 358], [50, 357], [52, 353], [55, 344], [58, 334], [60, 329],
    [63, 323], [66, 320], [70, 316], [75, 313], [80, 311], [85, 309], [90, 308],
    [95, 307], [103, 306], [125, 306], [130, 307], [136, 309], [140, 310],
    [145, 313], [149, 316], [150, 317], [152, 320], [155, 326], [158, 336], [160, 345],
    [162, 353], [164, 358], [165, 361],
  ], f);
  const opacity = lerpKeys([[0, 0], [1, .238], [2, .493], [3, .743], [4, 1]], f);
  const radius = lerpKeys([[0, 188], [1, 227], [2, 277], [3, 316], [4, 350], [5, 372], [6, 394], [8, 435], [10, 480], [13, 550]], f);
  const smoke = lerpKeys([[183, 0], [190, .12], [192, .19], [193, .19], [196, .31], [197, .31],
    [199, .39], [200, .39], [204, .55], [205, .55], [209, .71], [210, .71], [215, .88], [224, 1]], f);
  const mistAge = lerpKeys([[183, 183], [187, 188.5], [192, 193.4], [193, 193.4], [196, 195.9],
    [197, 195.9], [199, 197.8], [200, 197.8], [204, 203.7], [205, 203.7], [211, 211], [223, 224]], f);
  return { camera, spread, scale, color, light, caption, names, barTop, opacity, radius, smoke, mistAge };
}

const HEAD_X = [109, 211, 313, 426, 520];
const HEIGHT = [252, 286, 317, 284, 245];
const YAW = [-12, -3, -4, -21, 4];
// 左右两翼向内收肩，右二的面部随镜头侧转，中央保持正对镜头。
const SHOULDER = [-19, -9, 0, 13, 21];
const WIDTH = [.87, .94, 1, .91, .89];
export const KEY_LIGHTS = [
  [.52, .31, .4], [.72, .39, .4], [1.34, 1.12, 1.2], [.77, .64, .59], [1.22, .97, 1.46],
] as const;

export function member(f: number, i: number, rise = 55, p = shot(f)) {
  const depth = 2 - Math.abs(i - 2);
  const top = lerpKeys([
    [0, 131], [2, 128], [5, 122], [9, 117], [15, 111], [20, 108], [25, 105],
    [30, 102], [40, 99], [55, 96], [70, 95], [90, 94], [110, 94],
  ], p.camera);
  const approach = Math.min(1, p.camera / 65);
  const tilt = lerpKeys([[0, 2], [25, -.3], [47, -3], [72, -4.7], [110, -3.4]], p.camera);
  const sway = Math.sin(.073 * p.camera + i * 1.32);
  const height = HEIGHT[i]! * p.scale;
  const x = 319 + (HEAD_X[i]! - 319) * p.spread;
  const crown = top + [46, 23, 0, 21, 54][i]! * p.scale - (rise - 55) * depth / 2;
  const roll = i === 2 ? tilt : [-4, 1.2, 0, -2.4, 1.5][i]! + 1.35 * sway;
  const yaw = YAW[i]! * (.85 + .15 * approach) + (i === 1 || i === 3 ? 3 : 1) * sway;
  const pitch = (1 - approach) * 2.5 + 1.2 * Math.sin(.057 * p.camera + i);
  const width = WIDTH[i]! + (1 - approach) * .035;
  const bodyYaw = SHOULDER[i]! * (.65 + .35 * approach);
  const shoulder = crown + height / 4;
  return { x, top: crown, height, base: shoulder + .75 * height, z: depth * 83, yaw, roll, pitch, width, bodyYaw };
}

export function titleLetter(camera: number, index: number) {
  const age = camera - index * 5;
  const scale = lerpKeys([[0, 0], [3, .45], [6, .83], [10, 1.07], [16, 1.13], [26, 1.04], [40, 1]], age);
  const y = lerpKeys([[0, 104], [5, 86], [10, 77], [15, 74], [25, 76], [40, 80]], age);
  return { scale, y };
}

export function corners(camera: number) {
  const left = lerpKeys([[1, -47], [5, -25], [9, -17], [15, -11], [25, -5], [40, -1], [60, 0]], camera);
  const right = lerpKeys([[0, 24], [9, 12], [15, 7], [25, 3], [40, 1], [60, 0]], camera);
  const border = lerpKeys([[9, 0], [17, .21], [25, .47], [40, .81], [51, 1]], camera);
  return { left, right, border };
}
