// C252。帧号从零开始，圆与格子的坐标按 1920 × 1080 记录。
import type { BrickListDef } from '../../_lib/src/brick-list';

const GREEN = '#7CFF4A';
const AMBER = '#FFB44B';
const RED = '#FF4A67';

export const DEF: BrickListDef = {
  seg: { inStart: 1, inEnd: 62, outStart: 300, outEnd: 325 },
  durations: [62 / 60, 238 / 60, 26 / 60],
  irisIn: {
    cx: 972, cy: 1203,
    keys: [[1, 329.4], [2, 429.3], [3, 507.6], [4, 575.1], [5, 634.8], [6, 686.1], [7, 734.1], [8, 777], [9, 816.3], [10, 854.4], [11, 891], [12, 922.5], [13, 955.5], [14, 984], [15, 996.6], [16, 1021.8], [18, 1074], [20, 1118.7], [22, 1159.8], [24, 1196.1], [26, 1233], [28, 1263.6], [30, 1293], [32, 1320], [34, 1344.3], [36, 1366.8], [38, 1388.4], [42, 1425.6], [46, 1457.4], [50, 1482.3], [54, 1516.8], [58, 1526.1], [61, 1542], [62, 1560]],
  },
  irisOut: {
    cx: 972, cy: 1203,
    keys: [[300, 1560], [301, 1560], [302, 1134], [303, 1104], [304, 1086], [306, 1053.3], [307, 1038.3], [308, 1017.9], [309, 997.8], [310, 975.3], [311, 948.6], [312, 922.2], [313, 892.2], [314, 858.6], [315, 820.5], [316, 776.4], [317, 726.9], [318, 668.7], [319, 599.7], [320, 520.2], [321, 425.1], [322, 322.8], [323, 228.6], [324, 150], [325, 93.3], [326, 0]],
  },
  backdrop: { texture: 'minecraft:block/polished_blackstone_bricks', tile: 432, tint: '#6A6A6A' },
  corners: { x: 91, y: 63, lenX: 212, lenY: 278, width: 9, from: 18, slide: 64, frames: 74 },
  accents: { tr: [1488, 291], bl: [420, 964], lenX: 176, lenY: 230, width: 11, color: '#6A6A6A', opacity: 0.5 },
  title: {
    cx: 945, cy: 132, px: 14.1,
    rows: ['#DEFF43', '#C0FB2A', '#ACFC26', '#9EFD23', '#92FC1D', '#91FD1E', '#80FC19', '#74FD12'],
    shadow: [-0.4, -2.1], shadowColor: '#090909', from: 4, step: 1.5, keys: [[0, 0], [4, 1.3], [9, 1]], spin: 25, shear: 0.25,
  },
  caption: null,
  grid: {
    cols: 5, rows: 3, x0: 552.6, y0: 420.3, dx: 200.7, dy: 205.5,
    style: { size: 180, border: 7.2, fillTint: 0.011 },
    colors: [GREEN, GREEN, GREEN, GREEN, RED, AMBER, AMBER, AMBER, AMBER, AMBER, RED, RED, RED, RED, RED],
  },
  content: { kind: 'texture', inset: 8, yaw: 0, pitch: 0, appear: [3, 6, 1, 5, 20, 9, 7, 14, 8, 4, 9, 0, 3, 5, 5], keys: [[0, 0.07], [4, 0.68], [5, 1.02], [9, 1.2], [15, 0.86], [20, 1]] },
  nametag: { up: 23, px: 2.5 },
  defaults: [
    'allay', 'zombified_piglin', 'axolotl', 'bat', 'blaze', 'bee', 'panda', 'armadillo', 'fox', 'parrot', 'breeze', 'warden', 'creaking', 'endermite', 'guardian',
  ].map((n) => `minecraft:item/${n}_spawn_egg`),
};
