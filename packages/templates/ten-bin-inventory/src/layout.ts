// C251 十格点货单的数值（docs/templates/ten-bin-inventory.md）。按参考片 54 的帧号逐帧量（60 fps，362 帧）：
// 整屏暗色砖墙第 18 帧起从画面下边外的一个圆里张开，第 60 帧盖满；四角白色大括角滑进来，顶上“YOUR TEXT”逐字弹出；
// 2 × 5 的彩色格子里，十只生物第 47–78 帧先后弹出来（不是从左到右）；底下一行说明逐字打出来。
// 第 320 帧起整块收回画面中心的一个圆，第 347 帧没了。
// 量法：每帧和第 0 帧做差求包围盒，取圆的半宽和顶边；每格中心和最后的样子比，求东西出现的帧；位置和颜色按行列像素段量。
import type { BrickListDef } from '../../_lib/src/brick-list';

export const DEF: BrickListDef = {
  seg: { inStart: 17.5, inEnd: 60, outStart: 320, outEnd: 347 },
  durations: [0.725, 4.333, 0.467],
  irisIn: {
    cx: 960, cy: 1190,
    keys: [[17.5, 0], [18, 124], [19, 300], [20, 412], [21, 492], [22, 556], [23, 620], [24, 684], [25, 716], [26, 760], [27, 812], [28, 844],
      [29, 876], [30, 908], [31, 940], [32, 975], [36, 1100], [40, 1210], [45, 1330], [50, 1430], [56, 1500], [60, 1560]],
  },
  irisOut: {
    cx: 950, cy: 580,
    keys: [[320, 1115], [324, 1060], [327, 1000], [329, 960], [330, 916], [331, 888], [332, 852], [333, 820], [334, 780], [335, 724], [336, 664],
      [337, 600], [338, 528], [339, 432], [340, 336], [341, 236], [342, 152], [343, 88], [344, 52], [345, 20], [346, 4], [347, 0]],
  },
  backdrop: { texture: 'minecraft:block/polished_blackstone_bricks', tile: 432, tint: '#6A6A6A' },
  corners: { x: 91, y: 63, lenX: 212, lenY: 278, width: 9, from: 36, slide: 60, frames: 12 },
  accents: { tr: [1502, 337], bl: [404, 813], lenX: 176, lenY: 230, width: 6, color: '#8A8A8A', opacity: 0.55 },
  title: {
    cx: 954, cy: 187.5, px: 17.1,
    rows: ['#FCB365', '#FEA779', '#FF9B7E', '#FB8B8A', '#FF9DA8', '#FFAFDA', '#FFC1F4'],
    shadow: [-0.4, -1.4], shadowColor: '#090909', from: 30, step: 2, keys: [[0, 0], [4, 1.25], [8, 1]], spin: 18,
  },
  caption: { cx: 960, cy: 933, px: 4.6, from: 30, step: 0.8 },
  grid: {
    cols: 5, rows: 2, x0: 542.5, y0: 470.5, dx: 206, dy: 211,
    style: { size: 185, border: 6, fillTint: 0.1 },
    colors: ['#FA4457', '#A5FF41', '#4CF4C5', '#EB48FF', '#FF4A67', '#EA42FB', '#FFB44B', '#4CC0FF', '#428EFF', '#AAFA44'],
  },
  content: { kind: 'entity', inset: 22, yaw: 28, pitch: 10, appear: [52, 54, 47, 58, 70, 64, 61, 76, 65, 78], keys: [[0, 0], [3, 1.15], [7, 1]] },
  nametag: null,
  defaults: [
    'minecraft:witch', 'minecraft:wolf', 'minecraft:stray', 'minecraft:pillager', 'minecraft:wither_skeleton',
    'minecraft:drowned', 'minecraft:husk', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:blaze',
  ],
};
