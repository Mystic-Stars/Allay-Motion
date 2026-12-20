// C251。帧号从零开始，圆与格子的坐标按 1920 × 1080 记录。
import type { BrickListDef } from '../../_lib/src/brick-list';

export const DEF: BrickListDef = {
  seg: { inStart: 1, inEnd: 80, outStart: 320, outEnd: 360 },
  durations: [80 / 60, 4, 41 / 60],
  irisIn: {
    cx: 972, cy: 1203,
    keys: [[17.5, 0], [18, 168], [19, 329.4], [20, 429.3], [21, 507.6], [22, 575.1], [23, 634.8], [24, 686.1], [25, 734.1], [26, 777], [27, 816.3], [28, 854.4], [29, 891], [30, 922.5], [31, 955.5], [32, 984], [33, 996.6], [34, 1021.8], [36, 1074], [38, 1118.7], [40, 1159.8], [42, 1196.1], [44, 1233], [46, 1263.6], [48, 1293], [50, 1320], [52, 1344.3], [54, 1366.8], [56, 1388.4], [60, 1425.6], [64, 1457.4], [68, 1482.3], [72, 1516.8], [76, 1526.1], [79, 1542], [80, 1560]],
  },
  irisOut: {
    cx: 951, cy: 583.5,
    keys: [[320, 1134], [321, 1104], [322, 1086], [324, 1053.3], [325, 1038.3], [326, 1017.9], [327, 997.8], [328, 975.3], [329, 948.6], [330, 922.2], [331, 892.2], [332, 858.6], [333, 820.5], [334, 776.4], [335, 726.9], [336, 668.7], [337, 599.7], [338, 520.2], [339, 425.1], [340, 322.8], [341, 228.6], [342, 150], [343, 93.3], [344, 50.1], [345, 17.7], [346, 3.6], [347, 0]],
  },
  backdrop: { texture: 'minecraft:block/polished_blackstone_bricks', tile: 432, tint: '#6A6A6A' },
  corners: { x: 91, y: 63, lenX: 212, lenY: 278, width: 9, from: 36, slide: 64, frames: 74 },
  accents: { tr: [1486, 344], bl: [420, 806], lenX: 176, lenY: 230, width: 11, color: '#6A6A6A', opacity: 0.5 },
  title: {
    cx: 954, cy: 187.5, px: 15.8,
    rows: ['#FCD17D', '#FEB87F', '#FEA083', '#FE8E90', '#FE91AA', '#FF7BB0', '#FD6AC0', '#FFA2DA'],
    shadow: [-0.4, -1.85], shadowColor: '#090909', from: 30, step: 2, keys: [[0, 0], [4, 1.25], [8, 1]], spin: 18,
  },
  caption: { cx: 960, cy: 933, px: 3.95, from: 30, step: 0.8 },
  grid: {
    cols: 5, rows: 2, x0: 552.6, y0: 472.2, dx: 200.7, dy: 205.5,
    style: { size: 180, border: 7.2, fillTint: 0.011 },
    colors: ['#FA4457', '#A5FF41', '#4CF4C5', '#EB48FF', '#FF4A67', '#EA42FB', '#FFB44B', '#4CC0FF', '#428EFF', '#AAFA44'],
  },
  content: { kind: 'entity', inset: 22, yaw: -28, pitch: 12, appear: [52, 54, 47, 58, 70, 64, 61, 76, 65, 78], keys: [[0, 0.09], [2, 0.48], [4, 1.05], [9, 1.27], [12, 1.12], [17, 0.81], [20, 1]] },
  nametag: null,
  defaults: [
    'minecraft:witch', 'minecraft:wolf', 'minecraft:stray', 'minecraft:pillager', 'minecraft:wither_skeleton',
    'minecraft:drowned', 'minecraft:husk', 'minecraft:skeleton', 'minecraft:creeper', 'minecraft:blaze',
  ],
};
