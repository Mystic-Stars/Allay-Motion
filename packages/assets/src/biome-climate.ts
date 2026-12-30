// 自调的群系色板。每个群系按接近的气候归组，不包含游戏的色图。原有平原的颜色直接取方块目录。
import { TINTS } from './catalog';

type Color = readonly [number, number, number];
function rgb(hex: string): Color {
  const n = parseInt(hex.slice(1), 16);
  return [(n >>> 16) / 255, ((n >>> 8) & 255) / 255, (n & 255) / 255];
}
export type TerrainTint = 'grass' | 'foliage' | 'water';
const tones = (grass: string, foliage: string, water: string): Record<TerrainTint, Color> => ({
  grass: rgb(grass), foliage: rgb(foliage), water: rgb(water),
});

/** id 和 category 只用于光影包的表达式，和存档里的旧版数字 ID 无关。 */
export const BIOME_CLIMATES = {
  plains: { id: 1, category: 5, cat: 'PLAINS', temperature: 0.8, rainfall: 0.4, colors: tones(TINTS.grass, TINTS.foliage, TINTS.water) },
  forest: { id: 2, category: 6, cat: 'FOREST', temperature: 0.7, rainfall: 0.8, colors: tones('#78BD59', '#57A636', '#397CD7') },
  jungle: { id: 3, category: 7, cat: 'JUNGLE', temperature: 0.96, rainfall: 0.9, colors: tones('#5CCD43', '#39BA25', '#3197C8') },
  swamp: { id: 4, category: 8, cat: 'SWAMP', temperature: 0.8, rainfall: 0.9, colors: tones('#6C8637', '#65934A', '#56867D') },
  desert: { id: 5, category: 9, cat: 'DESERT', temperature: 2, rainfall: 0, colors: tones('#C8BB64', '#A9A23E', '#3985CA') },
  savanna: { id: 6, category: 10, cat: 'SAVANNA', temperature: 1.2, rainfall: 0, colors: tones('#B7AF4A', '#94A33E', '#4481DA') },
  taiga: { id: 7, category: 11, cat: 'TAIGA', temperature: 0.25, rainfall: 0.8, colors: tones('#88B57F', '#66A165', '#3971D2') },
  snowy_plains: { id: 8, category: 12, cat: 'ICY', temperature: 0, rainfall: 0.5, colors: tones('#93B59B', '#77A481', '#3658BE') },
  cherry_grove: { id: 9, category: 6, cat: 'FOREST', temperature: 0.5, rainfall: 0.8, colors: tones('#A1DB86', '#76CA64', '#5DB0D7') },
  badlands: { id: 10, category: 13, cat: 'MESA', temperature: 2, rainfall: 0, colors: tones('#987453', '#A27E3C', '#447DC2') },
  warm_ocean: { id: 11, category: 14, cat: 'OCEAN', temperature: 0.9, rainfall: 0.5, colors: tones('#80BF54', '#6BA950', '#20ACBF') },
  ocean: { id: 12, category: 14, cat: 'OCEAN', temperature: 0.5, rainfall: 0.5, colors: tones('#8FB660', '#70A653', '#356DCB') },
  river: { id: 13, category: 15, cat: 'RIVER', temperature: 0.5, rainfall: 0.5, colors: tones('#8ABD73', '#67AC58', '#417BDC') },
  nether_wastes: { id: 14, category: 16, cat: 'NETHER', temperature: 2, rainfall: 0, colors: tones('#BB7752', '#9F5B37', '#9C3B3E') },
  the_end: { id: 15, category: 17, cat: 'THEEND', temperature: 0.5, rainfall: 0, colors: tones('#ABB085', '#8C9C6A', '#676193') },
} as const;
export type BiomePreset = keyof typeof BIOME_CLIMATES;
export const BIOME_PRESETS = Object.keys(BIOME_CLIMATES) as [BiomePreset, ...BiomePreset[]];
const aliases: Record<string, BiomePreset> = {
  sunflower_plains: 'plains', meadow: 'plains', windswept_hills: 'plains', windswept_gravelly_hills: 'plains',
  birch_forest: 'forest', old_growth_birch_forest: 'forest', dark_forest: 'forest', flower_forest: 'forest', windswept_forest: 'forest',
  sparse_jungle: 'jungle', bamboo_jungle: 'jungle', lush_caves: 'jungle', mangrove_swamp: 'swamp',
  savanna_plateau: 'savanna', windswept_savanna: 'savanna', wooded_badlands: 'badlands', eroded_badlands: 'badlands',
  old_growth_pine_taiga: 'taiga', old_growth_spruce_taiga: 'taiga',
  snowy_taiga: 'snowy_plains', snowy_slopes: 'snowy_plains', ice_spikes: 'snowy_plains', grove: 'snowy_plains', frozen_peaks: 'snowy_plains',
  frozen_ocean: 'snowy_plains', deep_frozen_ocean: 'snowy_plains', frozen_river: 'snowy_plains', snowy_beach: 'snowy_plains',
  cold_ocean: 'ocean', deep_cold_ocean: 'ocean', deep_ocean: 'ocean', lukewarm_ocean: 'warm_ocean', deep_lukewarm_ocean: 'warm_ocean',
  crimson_forest: 'nether_wastes', warped_forest: 'nether_wastes', soul_sand_valley: 'nether_wastes', basalt_deltas: 'nether_wastes',
  small_end_islands: 'the_end', end_barrens: 'the_end', end_midlands: 'the_end', end_highlands: 'the_end',
};

export function biomePreset(id: string): BiomePreset | undefined {
  const key = id.startsWith('minecraft:') ? id.slice(10) : id;
  if (Object.hasOwn(BIOME_CLIMATES, key)) return key as BiomePreset;
  return Object.hasOwn(aliases, key) ? aliases[key] : undefined;
}

/** 只替换随群系而变的着色。红石、固定颜色的树叶和未着色的面保持原状。 */
export function terrainTint(tint: Color | null | undefined): TerrainTint | null {
  if (!tint) return null;
  const matches = (c: Color) => c[0] === tint[0] && c[1] === tint[1] && c[2] === tint[2];
  const c = BIOME_CLIMATES.plains.colors;
  return matches(c.grass) ? 'grass' : matches(c.foliage) ? 'foliage' : matches(c.water) ? 'water' : null;
}
