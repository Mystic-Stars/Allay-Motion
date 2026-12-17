// C252 十五席分配簿的数值（docs/templates/quartermaster-register.md）。按参考片 470 的帧号逐帧量（60 fps，327 帧）：
// 整屏暗色砖墙第 1 帧起从画面下边外的一个圆里张开，第 42 帧盖满；四角绿色大括角滑进来，顶上斜体的“CUSTOM LIST”逐字飞进来；
// 3 × 5 的格子里十五个刷怪蛋第 6 帧起一起弹出来，每格底下一个名牌。第 300 帧起整块收回画面下边的圆里，第 327 帧没了。
// 量法同 C251（_lib/src/brick-list.ts）：做差求包围盒取圆的半宽和顶边；位置和颜色按行列像素段量。
import type { BrickListDef } from '../../_lib/src/brick-list';

const GREEN = '#7CFF4A';
const AMBER = '#FFB44B';
const RED = '#FF4A67';

export const DEF: BrickListDef = {
  seg: { inStart: 0.5, inEnd: 42, outStart: 300, outEnd: 327 },
  durations: [0.708, 4.3, 0.467],
  irisIn: {
    cx: 960, cy: 1190,
    keys: [[0.5, 0], [1, 300], [2, 412], [3, 492], [4, 556], [5, 620], [6, 684], [7, 716], [8, 760], [9, 812], [10, 844], [11, 876], [12, 908],
      [13, 940], [14, 975], [18, 1100], [22, 1210], [27, 1330], [32, 1430], [38, 1500], [42, 1560]],
  },
  irisOut: {
    cx: 960, cy: 1190,
    keys: [[300, 1560], [305, 1300], [309, 1050], [311, 960], [312, 916], [313, 888], [314, 852], [315, 820], [316, 780], [317, 724], [318, 664],
      [319, 600], [320, 528], [321, 432], [322, 336], [323, 236], [324, 152], [325, 124], [327, 0]],
  },
  backdrop: { texture: 'minecraft:block/polished_blackstone_bricks', tile: 432, tint: '#6A6A6A' },
  corners: { x: 91, y: 63, lenX: 212, lenY: 278, width: 9, from: 14, slide: 60, frames: 12 },
  accents: { tr: [1505, 282], bl: [404, 973], lenX: 176, lenY: 230, width: 6, color: '#8A8A8A', opacity: 0.55 },
  title: {
    cx: 945, cy: 135, px: 13.3,
    rows: ['#D2FF6E', '#B6FF4A', '#9CFF3A', '#86F531', '#71E82A', '#5ED823', '#4CC81D'],
    shadow: [-0.4, -1.2], shadowColor: '#090909', from: 4, step: 1.5, keys: [[0, 0], [4, 1.3], [9, 1]], spin: 25, shear: 0.25,
  },
  caption: null,
  grid: {
    cols: 5, rows: 3, x0: 540, y0: 415, dx: 207, dy: 213,
    style: { size: 186, border: 6, fillTint: 0.1 },
    colors: [GREEN, GREEN, GREEN, GREEN, RED, AMBER, AMBER, AMBER, AMBER, AMBER, RED, RED, RED, RED, RED],
  },
  content: { kind: 'texture', inset: 8, yaw: 0, pitch: 0, appear: [6], keys: [[0, 0], [4, 1.1], [8, 1]] },
  nametag: { up: 25, px: 3 },
  defaults: [
    'allay', 'sniffer', 'axolotl', 'bat', 'blaze', 'bee', 'panda', 'armadillo', 'fox', 'parrot', 'phantom', 'warden', 'breeze', 'endermite', 'guardian',
  ].map((n) => `minecraft:item/${n}_spawn_egg`),
};
