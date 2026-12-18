// 方块面板的数据（docs/structures.md 13.3）：资源栈里所有命名空间为 minecraft 的方块状态文件就是可放的方块；
// 名字取资源栈的语言文件（jar 里的 en_us.json、资源索引里的 zh_cn.json，资源包可以覆盖），取不到用应用自带的名称表，再取不到显示 ID。
// 没有原版素材时退到应用自带的方块目录。纯函数部分单元测试直接测。
import { BLOCKS, NAMES } from '@allay/assets';

export interface BlockEntry {
  id: string;
  zh: string;
  en: string;
}

/** 方块状态文件路径 → 方块 ID；不是 minecraft 命名空间下一层的 .json 时为 null */
export function blockIdFromPath(path: string): string | null {
  const m = /^assets\/minecraft\/blockstates\/([a-z0-9_]+)\.json$/.exec(path);
  return m ? `minecraft:${m[1]}` : null;
}

/** 编辑器里不给放的方块：空气类、看不见的（docs/structures.md 3.2）、只在游戏里由别的方块生成的部件 */
const HIDDEN = /^minecraft:(air|cave_air|void_air|structure_void|structure_block|jigsaw|barrier|light|moving_piston|piston_head|bubble_column|nether_portal|end_portal|end_gateway|fire|soul_fire|frosted_ice)$/;

export function isPlaceable(id: string): boolean {
  return !HIDDEN.test(id);
}

export type LangTable = Readonly<Record<string, string>>;

/**
 * 一个方块的名字：这种语言的语言文件（block.minecraft.<路径>），其次应用自带的名称表，再其次另一种语言的语言文件
 * （本机游戏目录里常常只有 jar 里的 en_us.json，资源索引里的 zh_cn.json 没下载），最后是 ID 本身
 */
export function blockName(id: string, lang: LangTable | null, fallback: 'zh-CN' | 'en', other: LangTable | null = null): string {
  const key = `block.minecraft.${id.slice(id.indexOf(':') + 1)}`;
  const fromLang = lang?.[key];
  if (typeof fromLang === 'string' && fromLang.length > 0) return fromLang;
  const fromTable = NAMES[id]?.[fallback];
  if (fromTable) return fromTable;
  const fromOther = other?.[key];
  return typeof fromOther === 'string' && fromOther.length > 0 ? fromOther : id;
}

/** 列表：按 ID 排序、去掉不给放的 */
export function buildBlockList(ids: readonly string[], zh: LangTable | null, en: LangTable | null): BlockEntry[] {
  return [...new Set(ids)]
    .filter(isPlaceable)
    .sort()
    .map((id) => ({ id, zh: blockName(id, zh, 'zh-CN', en), en: blockName(id, en, 'en', zh) }));
}

/** 没有原版素材时的列表：应用自带的方块目录 */
export function catalogBlockList(): BlockEntry[] {
  return buildBlockList(Object.keys(BLOCKS), null, null);
}

/** 搜索：空格分词，每个词都要出现在 ID 或两种语言的名字里（不分大小写） */
export function searchBlocks(list: readonly BlockEntry[], query: string): BlockEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((b) => {
    const hay = `${b.id}\n${b.zh}\n${b.en}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** 语言文件（JSON 对象，值都是字符串）；读不出来为 null */
export function parseLang(bytes: Uint8Array | null): LangTable | null {
  if (!bytes) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const out: Record<string, string> = {};
    for (const [k, s] of Object.entries(v as Record<string, unknown>)) if (k.startsWith('block.minecraft.') && typeof s === 'string') out[k] = s;
    return out;
  } catch {
    return null;
  }
}

// ---- 分类（主控要求：照游戏创造模式物品栏的大类分组；规则写在这里，不读游戏的文件） ----

export const BLOCK_CATEGORIES = ['building', 'colored', 'natural', 'functional', 'redstone'] as const;
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];

const COLORS = 'white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black';
const COLORED = new RegExp(`^(?:(?:${COLORS})_(?:wool|carpet|terracotta|glazed_terracotta|concrete|concrete_powder|stained_glass|stained_glass_pane|shulker_box|bed|candle|banner|wall_banner|candle_cake))$|^(?:terracotta|glass|glass_pane|tinted_glass|shulker_box|candle|white_wool)$`);
const REDSTONE = /^(?:redstone_\w+|redstone|repeater|comparator|piston|sticky_piston|observer|hopper|dropper|dispenser|lever|\w+_button|\w+_pressure_plate|tripwire|tripwire_hook|daylight_detector|target|note_block|tnt|rail|powered_rail|detector_rail|activator_rail|lightning_rod|sculk_sensor|calibrated_sculk_sensor|crafter|slime_block|honey_block|\w*copper_bulb)$/;
const FUNCTIONAL = /^(?:crafting_table|furnace|blast_furnace|smoker|chest|trapped_chest|ender_chest|barrel|\w*anvil|enchanting_table|beacon|brewing_stand|\w*cauldron|\w+_bed|\w*lantern|\w*torch|\w*wall_torch|\w*campfire|bell|\w+_sign|\w+_wall_sign|\w+_hanging_sign|\w+_wall_hanging_sign|ladder|scaffolding|composter|loom|cartography_table|fletching_table|smithing_table|grindstone|stonecutter|lodestone|respawn_anchor|conduit|spawner|trial_spawner|vault|decorated_pot|flower_pot|potted_\w+|end_portal_frame|jukebox|chiseled_bookshelf|lectern|\w+_head|\w+_wall_head|\w+_skull|\w+_wall_skull|beehive|bee_nest|end_rod|chain|iron_chain|\w+_chain|glowstone|sea_lantern|shroomlight|\w*froglight|suspicious_sand|suspicious_gravel|heavy_core|creaking_heart|dried_ghast|copper_golem_statue|\w+_shelf)$/;
const NATURAL = /^(?:grass_block|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|dirt_path|farmland|mud|muddy_mangrove_roots|clay|gravel|sand|red_sand|snow|snow_block|powder_snow|ice|packed_ice|blue_ice|\w+_ore|ancient_debris|raw_\w+_block|\w+_log|\w+_stem|\w+_wood|\w+_hyphae|\w+_leaves|\w+_sapling|\w+_propagule|mangrove_roots|\w*mushroom\w*|\w+_fungus|\w+_roots|\w+_nylium|netherrack|soul_sand|soul_soil|magma_block|obsidian|crying_obsidian|bedrock|end_stone|stone|deepslate|tuff|calcite|dripstone_block|pointed_dripstone|\w*amethyst\w*|\w+_bud|moss_block|moss_carpet|pale_moss_\w+|\w*sculk\w*|short_grass|tall_grass|fern|large_fern|dead_bush|bush|\w*flower\w*|dandelion|poppy|blue_orchid|allium|azure_bluet|\w+_tulip|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|sunflower|lilac|rose_bush|peony|pitcher_plant|pink_petals|wildflowers|leaf_litter|spore_blossom|\w*azalea|\w*vine\w*|lily_pad|sugar_cane|cactus|bamboo|kelp|kelp_plant|seagrass|tall_seagrass|sea_pickle|\w*coral\w*|sponge|wet_sponge|melon|pumpkin|carved_pumpkin|jack_o_lantern|hay_block|wheat|carrots|potatoes|beetroots|cocoa|sweet_berry_bush|glow_lichen|hanging_roots|big_dripleaf\w*|small_dripleaf|cobweb|frogspawn|turtle_egg|sniffer_egg|snow_layer|water|lava|firefly_bush|cactus_flower|\w+_grass|creaking_heart|resin_clump|eyeblossom|open_eyeblossom|closed_eyeblossom|\w+_eyeblossom)$/;

/** 一个方块属于哪一类（顺序：彩色、红石、功能、自然，剩下的都是建筑方块） */
export function blockCategory(id: string): BlockCategory {
  const n = id.slice(id.indexOf(':') + 1);
  if (COLORED.test(n)) return 'colored';
  if (REDSTONE.test(n)) return 'redstone';
  if (FUNCTIONAL.test(n)) return 'functional';
  if (NATURAL.test(n)) return 'natural';
  return 'building';
}

export type PaletteRow = { kind: 'header'; key: 'recent' | BlockCategory; count: number } | { kind: 'block'; block: BlockEntry };

/** 列表的行：最近使用（不搜索时才有）、各大类，每组前面一个标题行；空的组不出现 */
export function paletteRows(list: readonly BlockEntry[], query: string, recent: readonly string[]): PaletteRow[] {
  const shown = searchBlocks(list, query);
  const rows: PaletteRow[] = [];
  if (!query.trim() && recent.length > 0) {
    const byId = new Map(list.map((b) => [b.id, b]));
    const r = recent.map((id) => byId.get(id)).filter((b): b is BlockEntry => !!b);
    if (r.length > 0) {
      rows.push({ kind: 'header', key: 'recent', count: r.length });
      for (const block of r) rows.push({ kind: 'block', block });
    }
  }
  for (const cat of BLOCK_CATEGORIES) {
    const items = shown.filter((b) => blockCategory(b.id) === cat).sort((a, b) => compareCreative(a.id, b.id));
    if (items.length === 0) continue;
    rows.push({ kind: 'header', key: cat, count: items.length });
    for (const block of items) rows.push({ kind: 'block', block });
  }
  return rows;
}

// ---- 组内顺序（主控要求：接近创造模式物品栏，同一种材料的一套放在一起；规则写在这里） ----

/** 木材的顺序（游戏物品栏里的顺序） */
const WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'bamboo', 'crimson', 'warped'];
/** 16 色的顺序（游戏物品栏里的顺序） */
const DYES = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
/** 一套里各件的顺序：本体在前，然后楼梯、台阶、墙……（去掉这些后缀剩下的就是“材料”） */
const VARIANTS = [
  '_log', '_stem', '_wood', '_hyphae', '_planks', '_stairs', '_slab', '_wall', '_fence', '_fence_gate', '_door', '_trapdoor', '_pressure_plate', '_button',
  '_sign', '_hanging_sign', '_leaves', '_sapling', '_propagule',
] as const;
/** 同一种颜色的方块里各件的顺序 */
const DYED = ['_wool', '_carpet', '_terracotta', '_glazed_terracotta', '_concrete', '_concrete_powder', '_stained_glass', '_stained_glass_pane', '_shulker_box', '_bed', '_candle', '_banner'];

function splitVariant(name: string): { material: string; variant: number } {
  let n = name;
  let stripped = false;
  if (n.startsWith('stripped_')) {
    n = n.slice('stripped_'.length);
    stripped = true;
  }
  // 最长的后缀优先（_fence_gate 先于 _fence）
  const order = VARIANTS.map((s, i) => [s, i] as const).sort((a, b) => b[0].length - a[0].length);
  for (const [suffix, i] of order) {
    if (n.endsWith(suffix) && n.length > suffix.length) return { material: n.slice(0, -suffix.length), variant: (i + 1) * 2 + (stripped ? 1 : 0) };
  }
  // 砖、瓦的本体是复数（stone_bricks），各件是单数（stone_brick_stairs）：本体按单数归到同一套
  return { material: /(?:bricks|tiles)$/.test(n) ? n.slice(0, -1) : n, variant: stripped ? 1 : 0 };
}

/**
 * 组内的排序键：先按材料（木材、颜色按游戏的顺序在前，其余按材料名），同一种材料里按件（本体、楼梯、台阶……），最后按 ID。
 * 例如橡木的原木、去皮原木、木板、楼梯、台阶、栅栏……排在一起，再是云杉的一套
 */
export function creativeSortKey(id: string): [number, string, number, string] {
  const name = id.slice(id.indexOf(':') + 1);
  for (const [ci, color] of DYES.entries()) {
    if (name.startsWith(`${color}_`) && !DYES.some((c) => c !== color && c.startsWith(`${color}_`) && name.startsWith(`${c}_`))) {
      const rest = `_${name.slice(color.length + 1)}`;
      const di = DYED.indexOf(rest);
      return [1, `${String(di < 0 ? 99 : di).padStart(2, '0')}`, ci, id];
    }
  }
  const { material, variant } = splitVariant(name);
  const wood = WOODS.indexOf(material);
  if (wood >= 0) return [0, String(wood).padStart(2, '0'), variant, id];
  return [2, material, variant, id];
}

export function compareCreative(a: string, b: string): number {
  const ka = creativeSortKey(a);
  const kb = creativeSortKey(b);
  for (let i = 0; i < 4; i++) {
    const x = ka[i]!;
    const y = kb[i]!;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// ---- 方块的显示名（方块面板取到列表时登记；快捷栏上方的物品名用） ----

const displayNames = new Map<string, BlockEntry>();

export function registerBlockNames(list: readonly BlockEntry[]): void {
  displayNames.clear();
  for (const e of list) displayNames.set(e.id, e);
}

/** 方块的名字：按界面语言取；不认识的方块用 ID 的路径 */
/** 方块面板登记过这个方块 */
export function isRegisteredBlock(id: string): boolean {
  return displayNames.has(id);
}

export function blockDisplayName(id: string, lang: string): string {
  const e = displayNames.get(id);
  if (e) return lang.startsWith('zh') ? e.zh : e.en;
  return id.slice(id.indexOf(':') + 1);
}

/** 方块面板登记过的全部方块（创造模式物品栏的标签页从这里取，按物品栏的顺序排） */
export function registeredBlocks(): BlockEntry[] {
  return [...displayNames.values()];
}
