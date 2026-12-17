// 创造模式物品栏的内容（游戏 26.1.2，主控 2026-12-09“创造物品栏要做全”）：各标签页按游戏的顺序，带组件的物品
// （药水、附魔书、山羊角、画、迷之炖菜、不祥之瓶、烟花火箭、不祥旗帜）按游戏的生成规则展开。
// 数据在 ../data/creative.json（只有 ID 和数值），规则和来源见 docs/decisions.md“创造物品栏”。
import { z } from 'zod';
import creativeJson from '../data/creative.json' with { type: 'json' };

const Id = z.string().regex(/^[a-z0-9_]{1,64}$/);

/**
 * 一叠物品带的组件（只收游戏创造物品栏里会出现的几种）。两叠能不能叠在一起看 id 和组件是否完全相同（stackKey）
 */
export const StackComponentsSchema = z.strictObject({
  /** 药水、喷溅药水、滞留药水、药箭 */
  potion: Id.optional(),
  /** 附魔书里存的附魔（附魔 → 等级） */
  storedEnchantments: z.record(Id, z.int().min(1).max(255)).optional(),
  /** 物品本身的附魔 */
  enchantments: z.record(Id, z.int().min(1).max(255)).optional(),
  /** 山羊角的乐器 */
  instrument: Id.optional(),
  /** 画的变种 */
  paintingVariant: Id.optional(),
  /** 烟花火箭的飞行时长 */
  flightDuration: z.int().min(1).max(3).optional(),
  /** 不祥之瓶的等级（0–4） */
  ominousAmplifier: z.int().min(0).max(4).optional(),
  /** 迷之炖菜的效果（游戏刻） */
  stewEffects: z.array(z.strictObject({ id: Id, duration: z.int().min(0).max(1_000_000) })).max(16).optional(),
  /** 不祥旗帜 */
  ominousBanner: z.literal(true).optional(),
});
export type StackComponents = z.infer<typeof StackComponentsSchema>;

/** 物品默认的属性修饰（游戏的 attribute_modifiers，只收提示框里显示的）；base 是玩家的基础攻击伤害、攻击速度要加上的那两条 */
const AttributeModifier = z.strictObject({
  attribute: Id,
  amount: z.number().finite(),
  op: z.enum(['add_value', 'add_multiplied_base', 'add_multiplied_total']),
  slot: z.enum(['any', 'mainhand', 'offhand', 'hand', 'feet', 'legs', 'chest', 'head', 'armor', 'body', 'saddle']),
  base: z.literal(true).optional(),
});
export type ItemAttributeModifier = z.infer<typeof AttributeModifier>;

const Effect = z.strictObject({
  category: z.enum(['beneficial', 'harmful', 'neutral']),
  color: z.string().regex(/^#[0-9A-F]{6}$/),
  mods: z.array(z.strictObject({ attribute: Id, amount: z.number(), op: z.enum(['ADD_VALUE', 'ADD_MULTIPLIED_BASE', 'ADD_MULTIPLIED_TOTAL']) })).optional(),
});
const PotionEffect = z.strictObject({ effect: Id, duration: z.int(), amplifier: z.int().min(0) });
const Vis = z.enum(['parent', 'search']).optional();
const Gen = z.discriminatedUnion('gen', [
  z.strictObject({ gen: z.literal('potions'), item: Id, vis: Vis }),
  z.strictObject({ gen: z.literal('instruments'), item: Id, vis: Vis }),
  z.strictObject({ gen: z.enum(['enchantedBooksMax', 'enchantedBooksAll', 'stews', 'ominousBottles', 'fireworks', 'paintings', 'ominousBanner']), vis: Vis }),
]);
const Entry = z.union([Id, z.strictObject({ id: Id, vis: z.enum(['parent', 'search']) }), Gen]);
export const CREATIVE_CATEGORY_TABS = ['building', 'colored', 'natural', 'functional', 'redstone', 'tools', 'combat', 'food', 'ingredients', 'spawnEggs'] as const;
export type CreativeCategory = (typeof CREATIVE_CATEGORY_TABS)[number];
const CreativeDataSchema = z.object({
  tabs: z.strictObject(Object.fromEntries(CREATIVE_CATEGORY_TABS.map((k) => [k, z.array(Entry)])) as Record<CreativeCategory, z.ZodArray<typeof Entry>>),
  effects: z.record(Id, Effect),
  potions: z.array(z.strictObject({ id: Id, name: Id.optional(), effects: z.array(PotionEffect).optional() })),
  enchantments: z.record(Id, z.int().min(1).max(255)),
  curses: z.array(Id),
  goatHorns: z.array(Id),
  paintings: z.array(z.strictObject({ id: Id, width: z.int().min(1).max(16), height: z.int().min(1).max(16) })),
  paintingAuthors: z.record(Id, z.string().max(128)),
  stews: z.array(z.strictObject({ effect: Id, duration: z.int() })),
  rarity: z.record(Id, z.enum(['uncommon', 'rare', 'epic'])),
  maxStack: z.record(Id, z.int().min(1).max(64)),
  equipSlot: z.record(Id, z.enum(['head', 'chest', 'legs', 'feet'])),
  attributes: z.record(Id, z.array(AttributeModifier).max(16)),
});
const DATA = CreativeDataSchema.parse(creativeJson);

export const MOB_EFFECTS = DATA.effects;
/** 药水 → 名字用的基础名（加长、加强的药水和普通的共用一个名字） */
export function potionBaseName(potion: string): string {
  return DATA.potions.find((p) => p.id === potion)?.name ?? potion;
}

/** 物品最多叠几个（游戏的 max_stack_size：写了 stacksTo 的照写的，有耐久的、盔甲、工具是 1，其余 64） */
export function itemMaxStack(id: string): number {
  return DATA.maxStack[id.replace(/^minecraft:/, '')] ?? 64;
}

/** 玩家能穿在哪（游戏的 equippable 组件：盔甲、鞘翅、雕刻过的南瓜、头颅）；不能穿为 null */
export function itemEquipSlot(id: string): 'head' | 'chest' | 'legs' | 'feet' | null {
  return DATA.equipSlot[id.replace(/^minecraft:/, '')] ?? null;
}
/** 物品默认的属性修饰（数据生成器的物品组件报告里取的）；没有的为空 */
export function itemAttributes(id: string): readonly ItemAttributeModifier[] {
  return DATA.attributes[id.replace(/^minecraft:/, '')] ?? [];
}

export const POTIONS: ReadonlyMap<string, readonly z.infer<typeof PotionEffect>[]> = new Map(DATA.potions.map((p) => [p.id, p.effects ?? []]));
/** 附魔 → 最高等级（游戏的注册表按 ID 排，创造物品栏照这个顺序） */
export const ENCHANTMENT_MAX_LEVEL: Readonly<Record<string, number>> = DATA.enchantments;
export const CURSE_ENCHANTMENTS: ReadonlySet<string> = new Set(DATA.curses);
export const PAINTING_AUTHORS: Readonly<Record<string, string>> = DATA.paintingAuthors;
export const PAINTING_SIZES: ReadonlyMap<string, { width: number; height: number }> = new Map(DATA.paintings.map((p) => [p.id, { width: p.width, height: p.height }]));

/** 创造物品栏里的一格：物品 ID（带命名空间）和组件 */
export interface CreativeStack {
  id: string;
  components?: StackComponents;
}

/** 两叠能不能叠在一起、搜索页去重：ID 加上组件（键排好序） */
export function stackKey(s: CreativeStack): string {
  if (!s.components) return s.id;
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v);
  const c = norm(s.components) as Record<string, unknown>;
  return Object.keys(c).length ? `${s.id}${JSON.stringify(c)}` : s.id;
}

type Expanded = CreativeStack & { vis: 'both' | 'parent' | 'search' };
const mc = (id: string) => `minecraft:${id}`;

function expand(e: z.infer<typeof Entry>): Expanded[] {
  if (typeof e === 'string') return [{ id: mc(e), vis: 'both' }];
  if ('id' in e) return [{ id: mc(e.id), vis: e.vis }];
  const vis = e.vis ?? 'both';
  switch (e.gen) {
    case 'potions':
      return DATA.potions.map((p) => ({ id: mc(e.item), components: { potion: p.id }, vis }));
    case 'instruments':
      return DATA.goatHorns.map((i) => ({ id: mc(e.item), components: { instrument: i }, vis }));
    case 'enchantedBooksMax':
      return Object.entries(DATA.enchantments).map(([id, max]) => ({ id: mc('enchanted_book'), components: { storedEnchantments: { [id]: max } }, vis }));
    case 'enchantedBooksAll':
      return Object.entries(DATA.enchantments).flatMap(([id, max]) => Array.from({ length: max }, (_, i) => ({ id: mc('enchanted_book'), components: { storedEnchantments: { [id]: i + 1 } }, vis })));
    case 'stews':
      return DATA.stews.map((s) => ({ id: mc('suspicious_stew'), components: { stewEffects: [{ id: s.effect, duration: s.duration }] }, vis }));
    case 'ominousBottles':
      return [0, 1, 2, 3, 4].map((a) => ({ id: mc('ominous_bottle'), components: { ominousAmplifier: a }, vis }));
    case 'fireworks':
      return [1, 2, 3].map((d) => ({ id: mc('firework_rocket'), components: { flightDuration: d }, vis }));
    case 'paintings':
      return DATA.paintings.map((p) => ({ id: mc('painting'), components: { paintingVariant: p.id }, vis }));
    case 'ominousBanner':
      return [{ id: mc('white_banner'), components: { ominousBanner: true }, vis }];
  }
}

const cache = new Map<string, readonly CreativeStack[]>();
/** 一个类别标签页里的物品（游戏的顺序；只在搜索页出现的不算） */
export function creativeTabItems(tab: CreativeCategory): readonly CreativeStack[] {
  let v = cache.get(tab);
  if (!v) {
    v = DATA.tabs[tab].flatMap(expand).filter((s) => s.vis !== 'search').map(({ id, components }) => (components ? { id, components } : { id }));
    cache.set(tab, v);
  }
  return v;
}

/** 搜索页的全部物品：各类别标签页里在搜索页可见的，按标签页顺序，ID 和组件相同的只留第一个 */
export function creativeSearchItems(): readonly CreativeStack[] {
  let v = cache.get('\u0000search');
  if (!v) {
    const seen = new Set<string>();
    const out: CreativeStack[] = [];
    for (const tab of CREATIVE_CATEGORY_TABS)
      for (const s of DATA.tabs[tab].flatMap(expand)) {
        if (s.vis === 'parent') continue;
        const stack = s.components ? { id: s.id, components: s.components } : { id: s.id };
        const k = stackKey(stack);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(stack);
      }
    v = out;
    cache.set('\u0000search', v);
  }
  return v;
}

/** 这个物品在哪个类别标签页里（第一个出现的；提示框里写类别名用） */
export function creativeCategoryOf(id: string): CreativeCategory | null {
  for (const tab of CREATIVE_CATEGORY_TABS) if (creativeTabItems(tab).some((s) => s.id === id)) return tab;
  return null;
}

/** 药水的颜色（游戏的规则：看得见的效果按等级 + 1 加权平均；没有效果时是水的颜色 #385DC6），#RRGGBB */
export function potionColor(potion: string | undefined): string {
  const effects = (potion && POTIONS.get(potion)) || [];
  let r = 0;
  let g = 0;
  let b = 0;
  let w = 0;
  for (const e of effects) {
    const c = MOB_EFFECTS[e.effect]?.color;
    if (!c) continue;
    const k = e.amplifier + 1;
    r += k * parseInt(c.slice(1, 3), 16);
    g += k * parseInt(c.slice(3, 5), 16);
    b += k * parseInt(c.slice(5, 7), 16);
    w += k;
  }
  if (w === 0) return '#385DC6';
  const hex = (v: number) => Math.floor(v / w).toString(16).padStart(2, '0').toUpperCase();
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
/** 物品的稀有度（名字的颜色）：物品自带的；本身有附魔时常见、少见升到稀有，稀有升到史诗 */
export function stackRarity(s: CreativeStack): Rarity {
  const base: Rarity = DATA.rarity[s.id.replace(/^minecraft:/, '')] ?? 'common';
  if (!s.components?.enchantments || Object.keys(s.components.enchantments).length === 0) return base;
  return base === 'common' || base === 'uncommon' ? 'rare' : 'epic';
}
export const RARITY_COLOR: Readonly<Record<Rarity, string>> = { common: '#FFFFFF', uncommon: '#FFFF55', rare: '#55FFFF', epic: '#FF55FF' };

/** 物品自带光效（附魔金苹果等，见 engine 的 glint.ts），或者带附魔 */
export function stackHasGlint(s: CreativeStack, defaultGlint: (id: string) => boolean): boolean {
  if (s.components?.enchantments && Object.keys(s.components.enchantments).length > 0) return true;
  return defaultGlint(s.id);
}
