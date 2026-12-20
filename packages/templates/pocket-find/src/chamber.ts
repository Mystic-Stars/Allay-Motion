// C101 第 36 帧。以远角为格点原点，x 向画面右下，z 向左下，入栈时转到 225° 镜头的世界坐标。
import type { StructureInput } from '@allay/template-sdk';
import { nearSides } from '../../_lib/src/structure-cutaway';

export const CHAMBER = 'minecraft:trial_chambers/chamber/chamber_4';
export const SIDE = 22;
const HEIGHT = 17;

export interface Section {
  azimuth: number;
  cutTop: number;
  cutNearWalls: boolean;
  cutDepth: number;
  wallKeep: number;
}

export function sectionFilter(size: readonly [number, number, number], section: Section) {
  const [width, height, depth] = size;
  const top = Math.max(1, height - section.cutTop);
  const near = nearSides(section.azimuth);
  return (x: number, y: number, z: number) => {
    if (y >= top) return false;
    if (!section.cutNearWalls || y < section.wallKeep) return true;
    const d = section.cutDepth;
    return !(near.east && x >= width - d || near.west && x < d || near.south && z >= depth - d || near.north && z < d);
  };
}

export function chamberGrid(section: Section): { grid: StructureInput; chest: boolean } {
  const size = [SIDE, HEIGHT, SIDE] as const;
  const near = nearSides(section.azimuth);
  const palette = ['minecraft:air'];
  const blocks = new Uint16Array(SIDE * SIDE * HEIGHT);
  const top = Math.max(1, HEIGHT - section.cutTop);
  function put(x: number, y: number, z: number, state: string) {
    if (y >= top) return;
    const id = 'minecraft:' + state;
    let index = palette.indexOf(id);
    if (index < 0) index = palette.push(id) - 1;
    blocks[(y * SIDE + SIDE - 1 - z) * SIDE + SIDE - 1 - x] = index;
  }

  // 地板与上层走廊。剖开时保留断面上的楼板、支柱和铜饰带。
  const brick = 'tuff_bricks';
  const copper = 'copper_block';
  const green = 'oxidized_copper';
  const pillar = (i: number) => i % 5 === 1 || i % 5 === 2;
  for (let z = 0; z < SIDE; z++) {
    for (let x = 0; x < SIDE; x++) {
      put(x, 0, z, brick);
      put(x, 1, z, green);
      // 后角悬台右侧是通到底层的井口，后墙下排灯从横廊上方露出来。
      const left = x < 7 || x < 12 && z >= 7 && z <= 11;
      const right = x >= 12 && z >= 7 && (x <= 16 || z <= 11);
      if (left || right) {
        const border = x === 6 && z >= 11 || x === 7 && z === 11 || x === 12 && z >= 11 ||
          x === 16 && z >= 11 || x >= 17 && z === 11 || z === 7 && x >= 8 || z === 11 && x === 11;
        put(x, 5, z, x >= 16 ? brick : 'polished_tuff');
        put(x, 6, z, border ? copper : green);
      }
      // L 形承重墙在铜沿下内退一格。格栅后有石墙，不能透出对面明亮的地板。
      if (x === 15 && z >= 10 && z <= 16 || z === 10 && x > 15 && x <= 19) {
        put(x, 2, z, 'copper_grate[waterlogged=false]');
        put(x, 3, z, brick);
        put(x, 4, z, brick);
      }
      if (x === 14 && z >= 9 && z <= 16 || z === 9 && x > 14 && x <= 19) {
        for (let y = 2; y <= 4; y++) put(x, y, z, brick);
      }
      if (z === 21 && pillar(x) && x >= 6 && x < 18 || x === 21 && pillar(z) && z >= 6 && z < 13) {
        for (let y = 1; y < 7; y++) put(x, y, z, y === 2 ? copper : brick);
      }
      if (x === 21 && (z === 16 || z === 21)) put(x, 1, z, brick);
      put(x, HEIGHT - 1, z, brick);
    }
  }

  // 每五格一根凸柱。小灯嵌在铜带上方，近墙切到墙脚为止。
  function retain(facing: boolean, depth: number, y: number) {
    return !section.cutNearWalls || !facing || depth >= section.cutDepth || y >= 2 && y < section.wallKeep;
  }
  for (let i = 0; i < SIDE; i++) {
    const thickness = i < 3 || pillar(i) ? 3 : 2;
    for (let depth = 0; depth < thickness; depth++) {
      for (let y = 1; y < top; y++) {
        const lamp = i % 5 === 4 && depth === 1 && (y === 3 || y === 8);
        const stripe = y === 2 || y === 7;
        const state = lamp ? 'copper_bulb[lit=true,powered=false]' : stripe ? copper : brick;
        for (const far of [true, false]) {
          const edge = far ? depth : SIDE - 1 - depth;
          // 切口只去墙体，上面搭好的平台和支柱仍然存在。两面墙在角上独立相交。
          if (retain(far ? near.south : near.north, depth, y)) put(i, y, edge, state);
          if (retain(far ? near.east : near.west, depth, y)) put(edge, y, i, state);
        }
      }
    }
  }

  // 三格宽的阶梯向后登上横廊，后角的顶板比走廊高两格半。
  for (let i = 0; i < 5; i++) {
    for (let x = 8; x <= 10; x++) {
      const z = 15 - i;
      for (let y = 2; y < 2 + i; y++) put(x, y, z, 'polished_tuff');
      put(x, 2 + i, z, 'oxidized_cut_copper_stairs[facing=south,half=bottom,shape=straight,waterlogged=false]');
    }
  }
  for (let x = 4; x < 9; x++) {
    for (let z = 4; z < 9; z++) {
      put(x, 8, z, 'polished_tuff');
      put(x, 9, z, 'tuff_brick_slab[type=bottom,waterlogged=false]');
      if (x >= 5 && x <= 7 && z >= 5 && z <= 7) put(x, 7, z, 'polished_tuff');
    }
  }

  // 两组网围住笼子，蛛网本身是交叉面方块。前后两个笼子各有独立的铜座。
  const spawner = 'trial_spawner[ominous=false,trial_spawner_state=inactive]';
  for (const [x, z] of [[4, 14], [9, 9]] as const) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        put(x + dx, 6, z + dz, Math.abs(dx) === Math.abs(dz) ? 'polished_tuff' : copper);
        if (dx !== 0 && dz !== 0) put(x + dx, 7, z + dz, 'cobweb');
      }
    }
    put(x, 7, z, spawner);
  }
  // 后笼露在悬台左上方。近笼站在切口最外排，左右是高低两级铜座。
  put(2, 7, 4, copper);
  put(2, 8, 4, spawner);
  const slab = 'cut_copper_slab[type=bottom,waterlogged=false]';
  if (!retain(near.west, 0, 2)) {
    for (let z = 18; z <= 20; z++) put(21, 2, z, copper);
    put(20, 2, 19, slab);
    put(20, 2, 20, slab);
    put(21, 3, 19, spawner);
  }
  return { grid: { size, palette, blocks }, chest: top > 7 && blocks[(7 * SIDE + 10) * SIDE + 1] === 0 };
}
