// 方块的发光等级（0–15）：资源包里没有这份数据，按游戏 Java 版 26.x 的方块属性手写。带灯光的合成用它决定
// 结构里哪些方块自己发亮（docs/02-engine.md 2.12.1）。没列出的方块不发光。
import { parseBlockState } from './structure';

type Level = number | ((props: Readonly<Record<string, string>>) => number);

const lit = (level: number): Level => (p) => (p.lit === 'true' ? level : 0);
/** 不写 lit 属性时按点着算：营火放下时就是点着的 */
const litByDefault = (level: number): Level => (p) => (p.lit === 'false' ? 0 : level);
const candles = (p: Readonly<Record<string, string>>): number => (p.lit === 'true' ? 3 * Math.min(4, Math.max(1, Number(p.candles) || 1)) : 0);

const LEVELS: Record<string, Level> = {
  beacon: 15,
  conduit: 15,
  end_gateway: 15,
  end_portal: 15,
  fire: 15,
  lava: 15,
  glowstone: 15,
  sea_lantern: 15,
  shroomlight: 15,
  jack_o_lantern: 15,
  lantern: 15,
  ochre_froglight: 15,
  pearlescent_froglight: 15,
  verdant_froglight: 15,
  redstone_lamp: lit(15),
  campfire: litByDefault(15),
  respawn_anchor: (p) => [0, 3, 7, 11, 15][Number(p.charges) || 0] ?? 0,
  torch: 14,
  wall_torch: 14,
  copper_torch: 14,
  copper_wall_torch: 14,
  end_rod: 14,
  cave_vines: (p) => (p.berries === 'true' ? 14 : 0),
  cave_vines_plant: (p) => (p.berries === 'true' ? 14 : 0),
  furnace: lit(13),
  smoker: lit(13),
  blast_furnace: lit(13),
  nether_portal: 11,
  crying_obsidian: 10,
  soul_fire: 10,
  soul_torch: 10,
  soul_wall_torch: 10,
  soul_lantern: 10,
  soul_campfire: litByDefault(10),
  redstone_ore: lit(9),
  deepslate_redstone_ore: lit(9),
  enchanting_table: 7,
  ender_chest: 7,
  glow_lichen: 7,
  redstone_torch: litByDefault(7),
  redstone_wall_torch: litByDefault(7),
  sculk_catalyst: 6,
  sea_pickle: (p) => (p.waterlogged === 'false' ? 0 : 3 + 3 * Math.min(4, Math.max(1, Number(p.pickles) || 1))),
  amethyst_cluster: 5,
  large_amethyst_bud: 4,
  medium_amethyst_bud: 2,
  small_amethyst_bud: 1,
  magma_block: 3,
  brewing_stand: 1,
  brown_mushroom: 1,
  dragon_egg: 1,
  end_portal_frame: 1,
  sculk_sensor: 1,
  calibrated_sculk_sensor: 1,
};

const COPPER_BULB: Record<string, number> = { '': 15, exposed_: 12, weathered_: 8, oxidized_: 4 };

/** 方块状态（minecraft:lantern[hanging=true]）的发光等级；认不出的、别的命名空间的为 0 */
export function blockLuminance(state: string): number {
  const s = parseBlockState(state);
  if (!s?.name.startsWith('minecraft:')) return 0;
  const path = s.name.slice('minecraft:'.length);
  const bulb = /^(?:waxed_)?(exposed_|weathered_|oxidized_)?copper_bulb$/.exec(path);
  if (bulb) return s.props.lit === 'true' ? COPPER_BULB[bulb[1] ?? '']! : 0;
  if (/^(?:waxed_)?(?:exposed_|weathered_|oxidized_)?copper_lantern$/.test(path)) return 15;
  if (/(?:^|_)candle$/.test(path)) return candles(s.props);
  if (/(?:^|_)candle_cake$/.test(path)) return s.props.lit === 'true' ? 3 : 0;
  const level = Object.hasOwn(LEVELS, path) ? LEVELS[path]! : 0;
  return typeof level === 'function' ? level(s.props) : level;
}
