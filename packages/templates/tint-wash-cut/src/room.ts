// 第 99 帧。以熔炉正面左下角为原点，+x 沿柜台向右，+z 朝外。
// 坐标是每格的最小角。遮住的墙背、地板和顶梁按可见部分延伸。
export interface RoomBlock {
  x: number;
  y: number;
  z: number;
  id: string;
  properties: Record<string, string>;
}

function workshopBlocks() {
  const blocks: RoomBlock[] = [];
  function put(x: number, y: number, z: number, name: string, properties: Record<string, string> = {}) {
    blocks.push({ x, y, z, id: `minecraft:${name}`, properties });
  }
  const wood = 'spruce_planks', gem = 'amethyst_block';
  const slab = { type: 'bottom', waterlogged: 'false' };
  const stair = { facing: 'north', half: 'bottom', shape: 'straight', waterlogged: 'false' };
  const hatch = { facing: 'east', half: 'bottom', open: 'false', powered: 'false', waterlogged: 'false' };
  const barrel = { facing: 'west', open: 'false' };
  const leaves = { persistent: 'true', distance: '1', waterlogged: 'false' };
  const upright = { north: 'false', south: 'false', east: 'false', west: 'false', waterlogged: 'false' };
  // 地板、木板背墙和天花板。柜台下露出一格高的箱盖。
  for (let x = -3; x <= 11; x++) {
    for (let z = -4; z <= 5; z++) {
      put(x, -3, z, wood);
      put(x, 6, z, gem);
    }
    for (let y = -2; y <= 5; y++) put(x, y, -4, x >= 1 && x < 5 ? wood : gem);
  }
  // 左石拱，中央门洞向内退两格。梁底用倒置楼梯和上半砖。
  for (let x = -3; x <= 7; x++) for (let y = -2; y <= 5; y++) {
    if (x < 1 || x > 4) put(x, y, -2, gem);
    else if (y === 2) put(x, y, -2, 'dark_oak_slab', { ...slab, type: 'top' });
    else if (y === 3) {
      put(x, y, -2, 'stone_stairs', { ...stair, facing: x < 3 ? 'west' : 'east', half: 'top' });
    } else if (y > 2 || y < 0) put(x, y, -2, 'stone');
  }
  for (let x = 1; x <= 4; x++) {
    // 上横梁下是两扇竖纹木板，门框向内退，右侧有一块亮色立柱。
    for (let y = 0; y < 3; y++) {
      if (x === 2 || x === 3) put(x, y, -3, 'spruce_trapdoor', { ...hatch, facing: 'north', open: 'true' });
      else put(x, y, -3, 'stripped_spruce_log', { axis: 'y' });
    }
    put(x, 2, -1, 'dark_oak_slab', { ...slab, type: 'top' });
  }
  put(-1, 0, -1, 'barrel', barrel);
  put(0, 0, -1, 'furnace', { facing: 'south', lit: 'false' });
  put(1, 0, -1, 'smooth_stone');
  put(2, 0, -1, 'fletching_table');
  put(1, 1, -1, 'stone_slab', slab);
  put(4, 1, -2, 'dark_oak_stairs', { ...stair, facing: 'east', half: 'top' });
  put(1, 1, -2, 'dark_oak_stairs', { ...stair, facing: 'west', half: 'top' });
  put(-1, 1, -1, 'dark_oak_stairs', { ...stair, half: 'top' });
  put(-1, 2, -1, 'azalea_leaves', leaves);
  put(0, 1, -1, 'stone');
  put(0, 2, -1, gem);
  put(0, 3, -1, gem);
  put(0, 4, -1, 'azalea_leaves', leaves);
  // 右侧低柜和高柜。窗口后面一格摆书架，窗台上留蜡烛。
  put(6, 0, -1, 'barrel', barrel);
  put(7, 1, 1, 'barrel', barrel);
  for (let z = -1; z <= 5; z++) for (let y = -2; y <= 5; y++) {
    if (z === 3 && y === 1) put(8, y, z, 'white_candle', { candles: '3', lit: 'true', waterlogged: 'false' });
    else if ((z === 2 || z === 3) && (y === 1 || y === 2)) put(9, y, z, y === 1 ? 'bookshelf' : wood);
    else put(8, y, z, gem);
  }
  // 门口两层晶簇覆在同一根紫晶柱上。左上和箱旁各露出一簇。
  const cluster = { facing: 'south', waterlogged: 'false' };
  for (const y of [1, 2]) {
    put(5, y, -1, gem);
    put(5, y, 0, 'amethyst_cluster', cluster);
  }
  put(1, 4, -1, 'amethyst_cluster', cluster);
  put(2, -2, 0, 'amethyst_cluster', { ...cluster, facing: 'up' });
  put(6, 2, 0, 'lantern', { hanging: 'true', waterlogged: 'false' });
  put(6, 3, 0, 'chain', { axis: 'y', waterlogged: 'false' });
  for (let x = 3; x <= 6; x++) {
    put(x, 4, 0, 'dark_oak_fence', { ...upright, east: x === 6 ? 'false' : 'true', west: x === 3 ? 'false' : 'true' });
  }
  put(7, 4, 0, 'azalea_leaves', leaves);
  put(6, 4, -1, 'azalea_leaves', leaves);
  put(4, 3, -1, 'stone_slab', { ...slab, type: 'top' });
  put(5, 3, -1, 'stone');
  // 活板门厚 3/16。台下支脚与箱体处于不同纵深，不能重叠占格。
  for (let x = -1; x < 6; x++) for (let z = 0; z <= 2; z++) put(x, 0, z, 'spruce_trapdoor', hatch);
  for (const x of [1, 3, 5]) for (const y of [-2, -1]) {
    put(x, y, 2, 'spruce_fence', upright);
  }
  // 箱盖左右边投影约为 x258 和 x363，中间被前排支脚遮住。
  put(3, -2, 0, 'chest', { facing: 'south', type: 'right', waterlogged: 'false' });
  put(4, -2, 0, 'chest', { facing: 'south', type: 'left', waterlogged: 'false' });
  for (let x = 6; x <= 7; x++) {
    put(x, -1, 2, 'spruce_stairs', { ...stair, facing: 'west' });
    put(x, -2, 3, 'spruce_stairs', stair);
    put(x, -2, 4, 'spruce_slab', slab);
  }
  put(7, -1, 3, 'azalea_leaves', leaves);
  return blocks;
}

export const ROOM = workshopBlocks();

// 结构网格以最小角为原点，按 Y、Z、X 排列。保留原点供网格复位。
export function roomGrid(crystal: string, wood: string, stone: string) {
  const xs = ROOM.map(b => b.x), ys = ROOM.map(b => b.y), zs = ROOM.map(b => b.z);
  const x = Math.min(...xs), y = Math.min(...ys), z = Math.min(...zs);
  const width = Math.max(...xs) - x + 1, height = Math.max(...ys) - y + 1, depth = Math.max(...zs) - z + 1;
  const blocks = new Uint16Array(width * height * depth);
  const palette = ['minecraft:air'];
  const blockEntities = [];
  const replacements = new Map([['minecraft:amethyst_block', crystal], ['minecraft:spruce_planks', wood], ['minecraft:stone', stone]]);
  for (const b of ROOM) {
    const index = ((b.y - y) * depth + b.z - z) * width + b.x - x;
    const props = Object.entries(b.properties).map(([k, v]) => `${k}=${v}`).join(',');
    const state = (replacements.get(b.id) ?? b.id) + (props ? `[${props}]` : '');
    if (!palette.includes(state)) palette.push(state);
    blocks[index] = palette.indexOf(state);
    if (b.id === 'minecraft:chest') blockEntities.push({ index, data: { kind: 'chest' } });
  }
  return { x, y, z, width, height, depth, blocks, palette, blockEntities };
}

// 由炉口、横梁、左右柜角和台沿的投影联合拟合。焦距按 640×360 计。
export const LENS = { x: 1.6066, y: 1.16768, z: 7.7821, yaw: .355901, pitch: .074654, focal: 387.2395 };

export function cameraAt(f: number, aspect = 16 / 9) {
  // 25 处角点在第 23–349 帧的径向变化相同，首尾小窗看不全时保持端值。
  const zoom = Math.max(.9793, Math.min(1.07535, 1 + .000303385 * (f - 99)));
  const halfHeight = Math.min(180, 320 / aspect);
  const fov = (360 / Math.PI) * Math.atan(halfHeight / (LENS.focal * zoom));
  return { ...LENS, zoom, fov };
}
