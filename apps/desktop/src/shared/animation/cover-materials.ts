// 没有原版层时，同一份几何换成自制布景积木。颜色只是图层属性，纹理和形状由状态选择。
// 此处只配布景，不替换手里的原版道具、盔甲和生物。
import type { z } from 'zod';
import type { LayerSchema } from './schema';

type Part = z.input<typeof LayerSchema>;
type Surface = [finish: string, color: string];
const palette = new Map<string, Surface>();
function swatch(finish: string, color: string, materials: string) {
  for (const key of materials.split(' ')) palette.set(key, [finish, color]);
}
swatch('rock', '#A2A4B3', 'stone andesite cobblestone');
swatch('rock', '#685866', 'cobbled_deepslate tuff');
swatch('rock', '#40394E', 'deepslate blackstone basalt');
swatch('rock', '#8D5137', 'dirt farmland');
swatch('rock', '#F1BF75', 'dirt_path');
swatch('rock', '#FFEBA9', 'sand end_stone');
swatch('rock', '#A780AE', 'mycelium');
swatch('rock', '#5B86E8', 'water');
swatch('rock', '#F28D5E', 'terracotta');
swatch('turf', '#FFFFFF', 'grass_block');
swatch('crown', '#6FA75C', 'oak_leaves');
swatch('crown', '#3D7752', 'spruce_leaves');
swatch('crown', '#FF91C5', 'cherry_leaves');
swatch('crown', '#98C336', 'jungle_leaves');
swatch('rod', '#AADC4F', 'sugar_cane short_grass');
swatch('rod', '#D2933D', 'dead_bush');
swatch('rod', '#FFDD47', 'wheat dandelion');
swatch('rod', '#FF4A33', 'poppy red_mushroom redstone_torch');
swatch('rod', '#4DE3FF', 'soul_fire');
swatch('plank', '#E2A35B', 'oak_planks oak_trapdoor');
swatch('plank', '#9D5535', 'spruce_planks spruce_slab');
swatch('plank', '#6E3C32', 'dark_oak_planks oak_door');
swatch('plank', '#48C3AF', 'warped_planks');
swatch('plank', '#FFCCCD', 'cherry_planks');
swatch('plank', '#AD4E71', 'crimson_planks');
swatch('bark', '#704330', 'oak_log stripped_spruce_log');
swatch('bark', '#FFCB87', 'stripped_oak_log birch_log');
swatch('bark', '#53293A', 'spruce_log dark_oak_log');
swatch('rail', '#673427', 'oak_fence dark_oak_fence spruce_fence');
swatch('brick', '#AD9B9A', 'stone_bricks');
swatch('brick', '#603E48', 'chiseled_deepslate deepslate_bricks');
swatch('brick', '#483853', 'polished_blackstone_bricks deepslate_tiles');
swatch('brick', '#D9674B', 'bricks');
swatch('brick', '#D68FFC', 'purpur_block');
swatch('brick', '#388785', 'dark_prismarine oxidized_copper');
swatch('brick', '#FFF4E7', 'quartz_bricks chiseled_quartz_block');
swatch('tile', '#FF741F', 'orange_wool');
swatch('tile', '#F0341B', 'red_wool redstone_block redstone_wire');
swatch('tile', '#DC1546', 'red_concrete');
swatch('tile', '#FF7E1D', 'orange_concrete');
swatch('tile', '#FFE93D', 'yellow_concrete');
swatch('tile', '#76E132', 'lime_concrete');
swatch('tile', '#0DCBDE', 'cyan_concrete diamond_block');
swatch('tile', '#314CEA', 'blue_concrete lapis_block');
swatch('tile', '#9325DE', 'purple_concrete');
swatch('tile', '#FA3BBA', 'magenta_concrete');
swatch('tile', '#21D077', 'emerald_block');
swatch('tile', '#291E41', 'black_concrete');
swatch('tile', '#ECA1DB', 'pink_concrete');
swatch('tile', '#68E4FF', 'light_blue_concrete');
swatch('tile', '#FFD347', 'gold_block');
swatch('tile', '#FFF7DF', 'iron_block smooth_quartz calcite white_concrete');
swatch('tile', '#CCDBFF', 'polished_andesite stone_pressure_plate');
swatch('tile', '#5D536E', 'polished_deepslate netherite_block');
swatch('tile', '#28204E', 'obsidian');
swatch('tile', '#FFFFFF', 'snow_block');
swatch('tile', '#579CFD', 'blue_ice blue_terracotta');
swatch('tile', '#99CFFF', 'ice packed_ice');
swatch('tile', '#9ADB50', 'slime_block');
swatch('ore', '#FCD546', 'deepslate_gold_ore');
swatch('ore', '#46E8EF', 'deepslate_diamond_ore beacon sea_lantern');
swatch('gem', '#C382FF', 'amethyst_block');
swatch('books', '#FFFFFF', 'bookshelf');
swatch('window', '#FFFFFF', 'glowstone honeycomb_block shroomlight lantern');
swatch('power', '#FFFFFF', 'observer dispenser sticky_piston piston furnace');
swatch('danger', '#FFFFFF', 'tnt');
swatch('chest', '#FFFFFF', 'chest barrel crafting_table');
swatch('glass', '#FFFFFF', 'glass');
swatch('flame', '#FF651C', 'lava magma_block campfire');

export function studioSet(layers: Part[]): Part[] {
  const result: Part[] = [];
  for (const l of layers) {
    if (l.type === 'item' || l.type === 'entity') continue;
    if (l.type === 'block' && typeof l.block === 'string') {
      const [finish, color] = palette.get(l.block.replace(/^minecraft:/, '')) ?? ['rock', '#B1A4A9'];
      const props = { ...l.props };
      // 原版箱子用 open 进入方块实体路径。布景积木的箱子是独立的静态模型。
      if (l.block === 'minecraft:chest') delete props.open;
      if (l.block === 'minecraft:redstone_wire' || l.block === 'minecraft:stone_pressure_plate') props.scaleY = 0.09;
      if (l.block === 'minecraft:lantern') props.scale = 0.55;
      if (l.block === 'minecraft:spruce_slab') props.scaleY = 0.5;
      result.push({ ...l, block: 'cover:stage', state: { finish }, color, props });
    } else result.push(l);
  }
  return result;
}
