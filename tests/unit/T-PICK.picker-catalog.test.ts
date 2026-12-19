// T-PICK 选择器的完整清单（docs/03-assets.md 3.7.2）：资源栈里的全部物品和方块各自来自哪一层、选择器条目的名字、分组、顺序和搜索。
// 层是现拼的文件列表（只有路径，不是原版文件）；名字是测试里写的语言表。
import { describe, expect, it } from 'vitest';
import { BLOCKS, ITEMS, listStackCatalog, MAX_STACK_CATALOG_ENTRIES, StackCatalogSchema, type CatalogLayer } from '../../packages/assets/src/index';
import { matchesEntry } from '../../packages/ui/src/editor/ResourcePicker';
import { buildBlockEntries, buildItemEntries, entryNames, ITEM_GROUPS } from '../../apps/desktop/src/renderer/features/params/picker-catalog';

const layer = (id: string, kind: CatalogLayer['kind'], paths: string[], enabled = true): CatalogLayer => ({
  id,
  kind,
  enabled,
  list: (prefix) => paths.filter((p) => p.startsWith(prefix)).sort(),
});
const item = (ns: string, path: string) => `assets/${ns}/items/${path}.json`;
const state = (ns: string, path: string) => `assets/${ns}/blockstates/${path}.json`;

const builtin = layer('builtin', 'builtin', [item('allay', 'wand'), 'assets/allay/textures/item/wand.png']);
const vanilla = layer('vanilla:26.1.2', 'vanilla', [
  item('minecraft', 'shield'), item('minecraft', 'diamond'), item('minecraft', 'stone'), item('minecraft', 'red_banner'),
  state('minecraft', 'stone'), state('minecraft', 'torch'), state('minecraft', 'chest'), state('minecraft', 'air'),
  // 原版 models/item 里的子模型不是物品
  'assets/minecraft/models/item/bow_pulling_0.json',
]);
const pack = layer('pack:abc', 'pack', [
  item('minecraft', 'shield'), // 覆盖原版的盾牌：仍算原版
  item('mypack', 'ruby'),
  item('mypack', 'tools/hammer'),
  state('mypack', 'ruby_block'),
  // 旧格式的命名空间（没有物品定义）：退到 models/item
  'assets/oldpack/models/item/gem.json',
]);

describe('T-PICK-1 资源栈的清单与来源', () => {
  it('物品取物品定义、方块取方块状态；原版 > 默认包 > 资源包，资源包覆盖原版的仍算原版', () => {
    const c = StackCatalogSchema.parse(listStackCatalog([builtin, vanilla, pack]));
    const items = Object.fromEntries(c.items.map((e) => [e.id, `${e.origin}@${e.layer}`]));
    expect(items).toEqual({
      'allay:wand': 'builtin@builtin',
      'minecraft:diamond': 'vanilla@vanilla:26.1.2',
      'minecraft:red_banner': 'vanilla@vanilla:26.1.2',
      'minecraft:shield': 'vanilla@vanilla:26.1.2',
      'minecraft:stone': 'vanilla@vanilla:26.1.2',
      'mypack:ruby': 'pack@pack:abc',
      'mypack:tools/hammer': 'pack@pack:abc',
      'oldpack:gem': 'pack@pack:abc',
    });
    expect(c.blocks.map((e) => `${e.id}:${e.origin}`)).toEqual(['minecraft:air:vanilla', 'minecraft:chest:vanilla', 'minecraft:stone:vanilla', 'minecraft:torch:vanilla', 'mypack:ruby_block:pack']);
  });

  it('关掉的层不算；同种来源里最上面的层胜出', () => {
    const upper = layer('pack:top', 'pack', [item('mypack', 'ruby')]);
    expect(listStackCatalog([builtin, vanilla, pack, upper]).items.find((e) => e.id === 'mypack:ruby')?.layer).toBe('pack:top');
    const off = listStackCatalog([builtin, layer(vanilla.id, 'vanilla', [item('minecraft', 'shield')], false), pack]);
    expect(off.items.find((e) => e.id === 'minecraft:shield')).toEqual({ id: 'minecraft:shield', origin: 'pack', layer: 'pack:abc' });
  });

  it('没有物品定义的旧版原版层按创造物品栏的 ID 认 models/item 下的物品', () => {
    const old = layer('vanilla:1.21.1', 'vanilla', ['assets/minecraft/models/item/diamond.json', 'assets/minecraft/models/item/bow_pulling_0.json']);
    const ids = listStackCatalog([builtin, old], new Set(['minecraft:diamond', 'minecraft:bow'])).items.map((e) => e.id);
    expect(ids).toEqual(['allay:wand', 'minecraft:diamond']);
  });

  it('每种最多 MAX_STACK_CATALOG_ENTRIES 项', () => {
    const many = layer('pack:many', 'pack', Array.from({ length: MAX_STACK_CATALOG_ENTRIES + 50 }, (_, i) => item('big', `x${i}`)));
    expect(listStackCatalog([builtin, many]).items.length).toBeLessThanOrEqual(MAX_STACK_CATALOG_ENTRIES);
  });
});

const tables = {
  zh: { 'item.minecraft.shield': '盾牌（语言表）', 'block.minecraft.torch': '火把', 'block.minecraft.stone': '石头' },
  en: { 'item.minecraft.shield': 'Shield', 'block.minecraft.torch': 'Torch', 'block.minecraft.stone': 'Stone', 'item.mypack.tools.hammer': 'Hammer', 'item.minecraft.red_banner': 'Red Banner' },
};

describe('T-PICK-2 条目的名字', () => {
  it('物品先找 item.*、再找 block.*；这种语言 → 名称表 → 另一种语言 → ID 拼的名字；路径里的 / 换成 .', () => {
    expect(entryNames('minecraft:shield', 'item', tables)).toEqual({ 'zh-CN': '盾牌（语言表）', en: 'Shield' });
    // 方块物品的名字在 block.* 下
    expect(entryNames('minecraft:stone', 'item', tables)).toEqual({ 'zh-CN': '石头', en: 'Stone' });
    // 中文语言表里没有：取名称表
    expect(entryNames('minecraft:red_banner', 'item', tables)['zh-CN']).toBe('红色旗帜');
    expect(entryNames('mypack:tools/hammer', 'item', tables)).toEqual({ 'zh-CN': 'Hammer', en: 'Hammer' });
    expect(entryNames('mypack:ruby', 'item', null)).toEqual({ 'zh-CN': 'Ruby', en: 'Ruby' });
    // 没有语言表时（没装游戏）用名称表
    expect(entryNames('minecraft:shield', 'item', null)).toEqual({ 'zh-CN': '盾牌', en: 'Shield' });
  });
});

describe('T-PICK-3 分组、顺序与搜索', () => {
  const stack = listStackCatalog([builtin, vanilla, pack]);

  it('物品：资源栈和物品目录的并集，按创造物品栏的标签页分组、按标签页里的顺序排，不在标签页里的进“其他”', () => {
    const entries = buildItemEntries(stack, tables);
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of Object.keys(ITEMS)) expect(ids).toContain(id);
    for (const id of ['minecraft:shield', 'minecraft:red_banner', 'mypack:ruby', 'allay:wand']) expect(ids).toContain(id);
    const group = (id: string) => entries.find((e) => e.id === id)!.group;
    expect(group('minecraft:shield')).toBe('combat');
    expect(group('minecraft:red_banner')).toBe('colored');
    expect(group('minecraft:stone')).toBe('building');
    expect(group('mypack:ruby')).toBe('other');
    // 组按 ITEM_GROUPS 的顺序连成一片
    const order = entries.map((e) => ITEM_GROUPS.indexOf(e.group as (typeof ITEM_GROUPS)[number]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // 同一标签页里按游戏的顺序：石头在橡木原木之后（建筑方块页从橡木开始）
    expect(ids.indexOf('minecraft:oak_log')).toBeLessThan(ids.indexOf('minecraft:stone'));
  });

  it('没有资源栈清单时（没装游戏）和以前一样只有应用自带的目录', () => {
    expect(buildItemEntries(null, null).map((e) => e.id).sort()).toEqual(Object.keys(ITEMS).sort());
    expect(buildBlockEntries(null, null).map((e) => e.id).sort()).toEqual(Object.keys(BLOCKS).sort());
  });

  it('方块：去掉不给放的（空气），按方块面板的大类分组', () => {
    const entries = buildBlockEntries(stack, tables);
    const ids = entries.map((e) => e.id);
    expect(ids).not.toContain('minecraft:air');
    expect(ids).toContain('minecraft:torch');
    expect(entries.find((e) => e.id === 'minecraft:torch')!.group).toBe('functional');
    expect(entries.find((e) => e.id === 'minecraft:chest')!.group).toBe('functional');
    expect(entries.find((e) => e.id === 'minecraft:torch')!.names).toEqual({ 'zh-CN': '火把', en: 'Torch' });
  });

  it('搜索按 ID、英文名（不分大小写）和中文名', () => {
    const entries = buildItemEntries(stack, tables);
    const find = (q: string) => entries.filter((e) => matchesEntry(e, q)).map((e) => e.id);
    expect(find('盾牌')).toEqual(['minecraft:shield']);
    expect(find('shield')).toContain('minecraft:shield');
    expect(find('HAMMER')).toEqual(['mypack:tools/hammer']);
    expect(find('mypack:')).toEqual(expect.arrayContaining(['mypack:ruby', 'mypack:tools/hammer']));
  });

  it('上千项的清单几毫秒内建好（打开选择器不卡）', () => {
    const big = layer('vanilla:big', 'vanilla', [
      ...Array.from({ length: 1600 }, (_, i) => item('minecraft', `thing_${i}`)),
      ...Array.from({ length: 1200 }, (_, i) => state('minecraft', `oak_thing_${i}_stairs`)),
    ]);
    const c = listStackCatalog([builtin, big]);
    const t0 = performance.now();
    buildItemEntries(c, tables);
    buildBlockEntries(c, tables);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
