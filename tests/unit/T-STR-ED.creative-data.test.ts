// 创造物品栏的内容和物品规则（主控 2026-12-09“创造物品栏要做全”）：标签页的内容和顺序、堆叠、装备、稀有度、药水颜色、提示框
import { describe, expect, it } from 'vitest';
import {
  creativeCategoryOf,
  creativeSearchItems,
  creativeTabItems,
  itemEquipSlot,
  itemMaxStack,
  potionColor,
  stackHasGlint,
  stackKey,
  stackRarity,
  StructureInventorySchema,
} from '../../packages/assets/src/index';
import { itemIconSpecOf } from '../../packages/engine/src/structure-view';
import { mayPlace, sameItem, setStack, emptyInventory, fromSavedInventory, toSavedInventory } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';
import { formatLang, formatTicks, tooltipLines } from '../../apps/desktop/src/renderer/features/structure-editor/item-tooltip';

const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id.replace('minecraft:', ''));

describe('标签页的内容（游戏的 CreativeModeTabs 顺序）', () => {
  it('每一页从游戏的第一个物品开始', () => {
    expect(ids(creativeTabItems('building').slice(0, 3))).toEqual(['oak_log', 'oak_wood', 'stripped_oak_log']);
    expect(ids(creativeTabItems('colored').slice(0, 3))).toEqual(['white_wool', 'light_gray_wool', 'gray_wool']);
    expect(ids(creativeTabItems('natural').slice(0, 1))).toEqual(['grass_block']);
    expect(ids(creativeTabItems('functional').slice(0, 1))).toEqual(['torch']);
    expect(ids(creativeTabItems('redstone').slice(0, 1))).toEqual(['redstone']);
    expect(ids(creativeTabItems('tools').slice(0, 3))).toEqual(['wooden_shovel', 'wooden_pickaxe', 'wooden_axe']);
    expect(ids(creativeTabItems('combat').slice(0, 2))).toEqual(['wooden_sword', 'stone_sword']);
    expect(ids(creativeTabItems('food').slice(0, 3))).toEqual(['apple', 'golden_apple', 'enchanted_golden_apple']);
    expect(ids(creativeTabItems('ingredients').slice(0, 2))).toEqual(['coal', 'charcoal']);
    expect(ids(creativeTabItems('spawnEggs').slice(0, 2))).toEqual(['spawner', 'trial_spawner']);
  });
  it('生成的物品带组件：药水、药箭、附魔书、山羊角、烟花、画', () => {
    const food = creativeTabItems('food');
    expect(food.filter((s) => s.id === 'minecraft:potion').length).toBeGreaterThan(40);
    expect(creativeTabItems('combat').find((s) => s.id === 'minecraft:tipped_arrow')?.components).toEqual({ potion: 'water' });
    const books = creativeTabItems('ingredients').filter((s) => s.id === 'minecraft:enchanted_book');
    // 类别页里每种附魔只放最高级
    expect(books.find((b) => b.components?.storedEnchantments?.sharpness)?.components).toEqual({ storedEnchantments: { sharpness: 5 } });
    expect(creativeTabItems('tools').filter((s) => s.id === 'minecraft:goat_horn').map((s) => s.components?.instrument)).toEqual(['ponder_goat_horn', 'sing_goat_horn', 'seek_goat_horn', 'feel_goat_horn', 'admire_goat_horn', 'call_goat_horn', 'yearn_goat_horn', 'dream_goat_horn']);
    expect(creativeTabItems('tools').filter((s) => s.id === 'minecraft:firework_rocket').map((s) => s.components?.flightDuration)).toEqual([1, 2, 3]);
  });
  it('搜索页是去重后的全部，附魔书每级都有', () => {
    const all = creativeSearchItems();
    expect(new Set(all.map(stackKey)).size).toBe(all.length);
    expect(all.filter((s) => s.id === 'minecraft:enchanted_book' && s.components?.storedEnchantments?.sharpness).length).toBe(5);
    expect(creativeCategoryOf('minecraft:diamond_sword')).toBe('combat');
  });
});

describe('物品规则', () => {
  it('最大堆叠数和装备部位按游戏的物品', () => {
    expect(itemMaxStack('minecraft:stone')).toBe(64);
    expect(itemMaxStack('minecraft:ender_pearl')).toBe(16);
    expect(itemMaxStack('minecraft:potion')).toBe(1);
    expect(itemMaxStack('minecraft:diamond_sword')).toBe(1);
    expect(itemEquipSlot('minecraft:diamond_helmet')).toBe('head');
    expect(itemEquipSlot('minecraft:elytra')).toBe('chest');
    expect(itemEquipSlot('minecraft:zombie_head')).toBe('head');
    expect(itemEquipSlot('minecraft:stone')).toBeNull();
  });
  it('盔甲格只收对应部位，副手什么都收', () => {
    expect(mayPlace(37, 'minecraft:iron_leggings')).toBe(true);
    expect(mayPlace(38, 'minecraft:iron_leggings')).toBe(false);
    expect(mayPlace(38, 'minecraft:elytra')).toBe(true);
    expect(mayPlace(40, 'minecraft:potion')).toBe(true);
  });
  it('组件不同的不算同一种；存档带着组件来回', () => {
    expect(sameItem({ id: 'minecraft:potion', components: { potion: 'swiftness' } }, { id: 'minecraft:potion', components: { potion: 'swiftness' } })).toBe(true);
    expect(sameItem({ id: 'minecraft:potion', components: { potion: 'swiftness' } }, { id: 'minecraft:potion', components: { potion: 'healing' } })).toBe(false);
    const inv = setStack(emptyInventory(), 3, { id: 'minecraft:enchanted_book', count: 1, components: { storedEnchantments: { mending: 1 } } });
    const saved = StructureInventorySchema.parse(toSavedInventory(inv, 'creative'));
    expect(fromSavedInventory(saved).inv.slots[3]).toEqual({ id: 'minecraft:enchanted_book', count: 1, components: { storedEnchantments: { mending: 1 } } });
  });
  it('稀有度、光效、药水颜色', () => {
    expect(stackRarity({ id: 'minecraft:enchanted_golden_apple' })).toBe('rare');
    expect(stackRarity({ id: 'minecraft:diamond_sword', components: { enchantments: { sharpness: 1 } } })).toBe('rare');
    expect(stackHasGlint({ id: 'minecraft:diamond_sword', components: { enchantments: { sharpness: 1 } } }, () => false)).toBe(true);
    expect(potionColor('swiftness')).toBe('#33EBFF');
    expect(potionColor('water')).toBe('#385DC6');
    const spec = itemIconSpecOf({ id: 'minecraft:potion', components: { potion: 'healing' } });
    expect(spec.tints?.potion?.map((c) => Math.round(c * 255))).toEqual([0xf8, 0x24, 0x23]);
    expect(itemIconSpecOf({ id: 'minecraft:enchanted_book' }).glint).toBe(true);
  });
});

describe('提示框（游戏的 getTooltipLines，创造模式）', () => {
  const table: Record<string, string> = {
    'item.minecraft.potion.effect.swiftness': 'Potion of Swiftness',
    'effect.minecraft.speed': 'Speed',
    'potion.withDuration': '%s (%s)',
    'potion.withAmplifier': '%s %s',
    'potion.potency.1': 'II',
    'potion.whenDrank': 'When Applied:',
    'attribute.name.movement_speed': 'Speed',
    'attribute.modifier.plus.2': '+%s%% %s',
    'item.minecraft.enchanted_book': 'Enchanted Book',
    'enchantment.minecraft.mending': 'Mending',
    'enchantment.minecraft.sharpness': 'Sharpness',
    'enchantment.minecraft.binding_curse': 'Curse of Binding',
    'enchantment.level.5': 'V',
  };
  const lang = (k: string) => table[k] ?? null;
  it('格式串和时长', () => {
    expect(formatLang('%2$s / %1$s %%', ['a', 'b'])).toBe('b / a %');
    expect(formatTicks(3600)).toBe('03:00');
    expect(formatTicks(20 * 3700)).toBe('01:01:40');
  });
  it('药水：效果、时长，空一行再写属性变化', () => {
    const lines = tooltipLines({ id: 'minecraft:potion', components: { potion: 'swiftness' } }, lang, 'x');
    expect(lines).toEqual([
      { text: 'Potion of Swiftness', color: '#FFFFFF' },
      { text: 'Speed (03:00)', color: '#5555FF' },
      { text: '', color: '#FFFFFF' },
      { text: 'When Applied:', color: '#AA00AA' },
      { text: '+20% Speed', color: '#5555FF' },
    ]);
  });
  it('附魔书：名字按稀有度、只有一级的不写等级，诅咒是红色；类别名在最后', () => {
    expect(tooltipLines({ id: 'minecraft:enchanted_book', components: { storedEnchantments: { mending: 1 } } }, lang, 'x', 'Ingredients')).toEqual([
      { text: 'Enchanted Book', color: '#55FFFF' },
      { text: 'Mending', color: '#AAAAAA' },
      { text: 'Ingredients', color: '#5555FF' },
    ]);
    expect(tooltipLines({ id: 'minecraft:enchanted_book', components: { storedEnchantments: { sharpness: 5, binding_curse: 1 } } }, lang, 'x').slice(1)).toEqual([
      { text: 'Sharpness V', color: '#AAAAAA' },
      { text: 'Curse of Binding', color: '#FF5555' },
    ]);
  });
  it('没有语言表时只有名字', () => {
    expect(tooltipLines({ id: 'minecraft:potion', components: { potion: 'swiftness' } }, null, 'Potion')).toEqual([{ text: 'Potion', color: '#FFFFFF' }]);
  });
});

describe('游戏语言表', () => {
  it('按界面语言取，中文表没有的键退回英文表；两份都没有时为 null', async () => {
    const { langOf } = await import('../../apps/desktop/src/renderer/features/structure-editor/item-names');
    const lang = langOf({ zh: { 'item.minecraft.apple': '苹果' }, en: { 'item.minecraft.apple': 'Apple', 'effect.minecraft.speed': 'Speed' } }, 'zh-CN')!;
    expect(lang('item.minecraft.apple')).toBe('苹果');
    expect(lang('effect.minecraft.speed')).toBe('Speed');
    expect(lang('item.minecraft.stick')).toBeNull();
    expect(langOf({ zh: { 'item.minecraft.apple': '苹果' }, en: null }, 'en')).toBeNull();
    expect(langOf({ zh: null, en: null }, 'zh-CN')).toBeNull();
  });
});

describe('属性行（游戏的 ItemAttributeModifiers.Display.Default）', () => {
  const table: Record<string, string> = {
    'item.minecraft.diamond_sword': 'Diamond Sword',
    'item.minecraft.netherite_chestplate': 'Netherite Chestplate',
    'item.minecraft.wooden_axe': 'Wooden Axe',
    'item.modifiers.mainhand': 'When in Main Hand:',
    'item.modifiers.chest': 'When on Chest:',
    'attribute.modifier.equals.0': '%s %s',
    'attribute.modifier.plus.0': '+%s %s',
    'attribute.name.attack_damage': 'Attack Damage',
    'attribute.name.attack_speed': 'Attack Speed',
    'attribute.name.armor': 'Armor',
    'attribute.name.armor_toughness': 'Armor Toughness',
    'attribute.name.knockback_resistance': 'Knockback Resistance',
  };
  const lang = (k: string) => table[k] ?? null;
  it('武器：基础伤害和速度加上玩家的基础值，深绿色、前面一个空格', () => {
    expect(tooltipLines({ id: 'minecraft:diamond_sword' }, lang, 'x')).toEqual([
      { text: 'Diamond Sword', color: '#FFFFFF' },
      { text: '', color: '#FFFFFF' },
      { text: 'When in Main Hand:', color: '#AAAAAA' },
      { text: ' 7 Attack Damage', color: '#00AA00' },
      { text: ' 1.6 Attack Speed', color: '#00AA00' },
    ]);
  });
  it('盔甲：正数蓝色，击退抗性乘 10；附魔行在属性行前面', () => {
    expect(tooltipLines({ id: 'minecraft:netherite_chestplate', components: { enchantments: { mending: 1 } } }, (k) => (k === 'enchantment.minecraft.mending' ? 'Mending' : lang(k)), 'x').slice(1)).toEqual([
      { text: 'Mending', color: '#AAAAAA' },
      { text: '', color: '#FFFFFF' },
      { text: 'When on Chest:', color: '#AAAAAA' },
      { text: '+8 Armor', color: '#5555FF' },
      { text: '+3 Armor Toughness', color: '#5555FF' },
      { text: '+1 Knockback Resistance', color: '#5555FF' },
    ]);
  });
  it('斧头、锄头、铲子一个一叠（数据生成器的报告）', () => {
    expect(itemMaxStack('minecraft:wooden_axe')).toBe(1);
    expect(itemMaxStack('minecraft:netherite_hoe')).toBe(1);
    expect(itemMaxStack('minecraft:iron_shovel')).toBe(1);
  });
});
