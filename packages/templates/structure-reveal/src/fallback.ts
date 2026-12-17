// 没有结构可画时（没有原版素材、导入的结构不在这台电脑上）的退路：一座手写的小屋（自己设计的布局，不是原版结构）。
// 方块按方块目录画；方块目录要的贴图也不全（完全没有素材）时画成纯色的方块，不出现品红黑的占位图（batch-1-review R-01）。
import type { Cell } from './reveal';

export interface HutBlock extends Cell {
  /** 方块目录里的 ID */
  id: string;
}

/** 方块 → 没有贴图时的纯色（sRGB） */
export const HUT_COLORS: Readonly<Record<string, string>> = {
  'minecraft:cobblestone': '#7a7a7a',
  'minecraft:oak_planks': '#a2824e',
  'minecraft:oak_log': '#6b5030',
  'minecraft:glass': '#c8e6f0',
  'minecraft:crafting_table': '#8a5a2e',
};

/** 7 × 5 × 7 的小屋：圆石地板、原木角柱、木板墙（南面开门、东西开窗）、木板屋顶，屋里一张工作台 */
export function hutLayout(): { size: [number, number, number]; blocks: HutBlock[] } {
  const X = 7;
  const Y = 5;
  const Z = 7;
  const blocks: HutBlock[] = [];
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) {
        const edgeX = x === 0 || x === X - 1;
        const edgeZ = z === 0 || z === Z - 1;
        let id: string | null = null;
        if (y === 0) id = 'minecraft:cobblestone';
        else if (y === Y - 1) id = 'minecraft:oak_planks';
        else if (edgeX && edgeZ) id = 'minecraft:oak_log';
        else if (edgeX || edgeZ) {
          const door = z === Z - 1 && x === 3 && y <= 2;
          const window = edgeX && z === 3 && y === 2;
          id = door ? null : window ? 'minecraft:glass' : 'minecraft:oak_planks';
        } else if (y === 1 && x === 2 && z === 2) id = 'minecraft:crafting_table';
        if (id) blocks.push({ x, y, z, id });
      }
  return { size: [X, Y, Z], blocks };
}
