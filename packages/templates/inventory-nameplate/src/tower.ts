// C207。以塔心为水平原点搭建四向对称的楼层，放置状态由资源栈烘焙。
import type { SetupContext, StructureInput, StructureMesh } from '@allay/template-sdk';

export const RUIN = 'minecraft:ancient_city/structures/tall_ruin_1';
const SIDE = 11;
const HEIGHT = 20;
const RADIUS = 5;

export function towerGrid(): StructureInput {
  const palette = ['minecraft:air'];
  const blocks = new Uint16Array(SIDE * SIDE * HEIGHT);
  function place(x: number, y: number, z: number, state: string) {
    const id = 'minecraft:' + state;
    let slot = palette.indexOf(id);
    if (slot < 0) slot = palette.push(id) - 1;
    blocks[(y * SIDE + z + RADIUS) * SIDE + x + RADIUS] = slot;
  }

  const tile = 'deepslate_tiles';
  const brick = 'deepslate_bricks';
  const pillar = 'polished_basalt[axis=y]';
  const post = 'deepslate_tile_wall[east=none,north=none,south=none,up=true,waterlogged=false,west=none]';
  const bottom = 'deepslate_tile_slab[type=bottom,waterlogged=false]';
  const top = 'deepslate_tile_slab[type=top,waterlogged=false]';

  for (let z = -4; z <= 4; z++) {
    for (let x = -4; x <= 4; x++) {
      const radius = Math.max(Math.abs(x), Math.abs(z));
      const diagonal = Math.abs(x) + Math.abs(z);
      // 切去方台的四角。正交投影后前沿留下三个相隔两格的齿。
      if (diagonal <= 6) {
        place(x, 0, z, tile);
        place(x, 1, z, radius === 4 ? tile : brick);
      }
      if (radius <= 2) {
        for (let y = 2; y <= 16; y++) {
          const recess = y < 7 && diagonal === 3;
          if (!recess) place(x, y, z, y < 7 && diagonal === 4 ? tile : brick);
        }
      }
      // 中层挑台和檐下托梁，在四条梯井处留口。
      if (diagonal <= 5) {
        place(x, 7, z, brick);
        if (radius === 4) place(x, 8, z, 'deepslate_brick_slab[type=bottom,waterlogged=false]');
      }
      if (diagonal <= 7) place(x, 13, z, tile);
      // f60 底座实宽 106 px、挑台 94 px、屋顶 118 px。每格斜投影约 5.83 px。
      // 柱脚的上半砖向外挑一格，最底层四角仍为空。
      if (radius === 4 && diagonal === 7) {
        place(x, 0, z, top);
        place(x, 1, z, tile);
        place(x, 7, z, brick);
        place(x, 8, z, bottom);
      }
      if (radius === 4 && diagonal === 6) place(x, 7, z, brick);
    }
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const eastWest = sx > 0 ? 'east' : 'west';
      const northSouth = sz > 0 ? 'south' : 'north';
      // 外挑两格的切角台阶收在立柱下，不挤占梯井。
      for (let i = 1; i <= 3; i++) {
        for (const y of [0, 1]) {
          const state = y === 0 && i === 3 ? top : tile;
          place(5 * sx, y, i * sz, state);
          place(i * sx, y, 5 * sz, state);
        }
      }
      for (let y = 2; y < 8; y++) {
        place(3 * sx, y, 3 * sz, pillar);
        place(2 * sx, y, 3 * sz, 'ladder[facing=' + (sx > 0 ? 'west' : 'east') + ',waterlogged=false]');
        place(3 * sx, y, 2 * sz, 'ladder[facing=' + (sz > 0 ? 'north' : 'south') + ',waterlogged=false]');
      }
      for (let y = 8; y <= 16; y++) {
        place(3 * sx, y, 2 * sz, 'ladder[facing=' + eastWest + ',waterlogged=false]');
        place(2 * sx, y, 3 * sz, 'ladder[facing=' + northSouth + ',waterlogged=false]');
        if (y < 13) {
          if (y < 10) place(3 * sx, y, 3 * sz, 'chiseled_deepslate');
          // 把细柱移出两道梯井前方，露出梯级和檐下间隙。
          place(4 * sx, y, 3 * sz, post);
          place(3 * sx, y, 4 * sz, post);
          place(4 * sx, y, sz, post);
          place(sx, y, 4 * sz, post);
        }
      }
      // 斜对角能同时看见四盏吊灯。交梁下的空气保留通透的轮廓。
      place(2 * sx, 17, 2 * sz, 'soul_lantern[hanging=true,waterlogged=false]');
      place(2 * sx, 18, 2 * sz, tile);
    }
  }

  // 屋顶的井字梁，两条方向均越过外墙一格，檐口由台阶和上下半砖收边。
  for (const sign of [-1, 1]) {
    for (const y of [0, 1]) {
      place(5 * sign, y, 0, tile);
      place(0, y, 5 * sign, tile);
    }
    for (let i = -5; i <= 5; i++) {
      place(i, 19, 2 * sign, tile);
      place(2 * sign, 19, i, tile);
    }
    for (let i = -4; i <= 4; i++) {
      const dist = Math.abs(i);
      const side = (y: number, state: string) => {
        place(i, y, 5 * sign, state);
        place(5 * sign, y, i, state);
      };
      side(14, dist === 4 ? top : tile);
      side(15, dist === 4 ? tile : top);
      if (dist >= 3 || dist === 0) side(16, dist === 0 ? post : tile);
      side(17, tile);
      if (dist === 4) side(18, tile);
      if (dist === 3) side(19, bottom);
      if (dist < 4) {
        place(i, 18, 5 * sign, 'deepslate_tile_stairs[facing=' + (sign > 0 ? 'north' : 'south') + ',half=bottom,shape=straight,waterlogged=false]');
        place(5 * sign, 18, i, 'deepslate_tile_stairs[facing=' + (sign > 0 ? 'west' : 'east') + ',half=bottom,shape=straight,waterlogged=false]');
      }
      place(i, 14, 4 * sign, tile);
      place(4 * sign, 14, i, tile);
      if (dist === 2 || dist === 3) {
        place(i, 18, 4 * sign, tile);
        place(4 * sign, 18, i, tile);
      }
    }
  }
  return { size: [SIDE, HEIGHT, SIDE], palette, blocks };
}

// 只给现场搭建的网格加局部遮蔽。按邻近实心格和上方遮雨层衰减，细杆、梯子和灯不挡光。
export function shadeTower(ctx: SetupContext, mesh: StructureMesh, grid: StructureInput) {
  const solid = grid.palette.map((id) => !/air|ladder|lantern|wall|slab|stairs/.test(id));
  function occupied(x: number, y: number, z: number) {
    if (x < 0 || x >= SIDE || z < 0 || z >= SIDE || y < 0 || y >= HEIGHT) return false;
    return solid[grid.blocks[(y * SIDE + z) * SIDE + x]!] === true;
  }
  mesh.object.traverse((node) => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    const pos = node.geometry.getAttribute('position');
    const color = node.geometry.getAttribute('color');
    if (!pos || !color) return;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.round(pos.getX(i));
      const y = Math.round(pos.getY(i));
      const z = Math.round(pos.getZ(i));
      let neighbors = 0;
      for (let corner = 0; corner < 8; corner++) {
        if (occupied(x - (corner & 1), y - ((corner >> 1) & 1), z - (corner >> 2))) neighbors++;
      }
      const roof = occupied(x, y + 2, z) || occupied(x - 1, y + 2, z - 1);
      const occlusion = 1 - 0.13 * Math.max(0, neighbors - 4);
      const ambient = y <= 2 ? .68 : y >= 8 && y <= 13 ? 1.16 : 1;
      const gain = (roof ? 0.64 : 0.86) * occlusion * ambient;
      color.setXYZ(i, color.getX(i) * gain, color.getY(i) * gain, color.getZ(i) * gain);
    }
    color.needsUpdate = true;
  });
}
