// T-PICK 选择器的完整清单（docs/03-assets.md 3.7.2）：资源栈里的全部物品和方块各自来自哪一层、选择器条目的名字、分组、顺序和搜索。
// 层是现拼的文件列表（只有路径，不是原版文件）；名字是测试里写的语言表。
import { describe, expect, it } from 'vitest';
import { BLOCKS, ITEMS, listStackCatalog, MAX_STACK_CATALOG_ENTRIES, StackCatalogSchema, type CatalogLayer } from '../../packages/assets/src/index';
import { matchesEntry } from '../../packages/ui/src/editor/ResourcePicker';
import { GameLangSchema, isGameLangKey, isPackNameKey } from '../../apps/desktop/src/shared/resources';
import { buildBlockEntries, buildItemEntries, entryNames, ITEM_GROUPS, layerGroupKey, sourceGroups } from '../../apps/desktop/src/renderer/features/params/picker-catalog';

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

  it('资源包的条目再多也挤不掉原版和默认包的（上限按 原版 > 默认包 > 资源包 的顺序填）', () => {
    const many = layer('pack:many', 'pack', Array.from({ length: MAX_STACK_CATALOG_ENTRIES + 50 }, (_, i) => item('big', `x${i}`)));
    const { items } = listStackCatalog([builtin, vanilla, many]);
    expect(items).toHaveLength(MAX_STACK_CATALOG_ENTRIES);
    const ids = new Set(items.map((e) => e.id));
    for (const id of ['minecraft:shield', 'minecraft:diamond', 'allay:wand']) expect(ids.has(id), id).toBe(true);
  });

  it('层 id 很长（本机版本目录名最长 255 个字符）时清单照样通过校验', () => {
    const longVanilla = { ...vanilla, id: `vanilla:local:${'v'.repeat(255)}` };
    expect(() => StackCatalogSchema.parse(listStackCatalog([builtin, longVanilla]))).not.toThrow();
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

  it('物品：资源栈和物品目录的并集，按创造物品栏的标签页分组、按标签页里的顺序排，不在标签页里的进“其他”，资源包和默认包新增的排在最后', () => {
    const entries = buildItemEntries(stack, tables);
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of Object.keys(ITEMS)) expect(ids).toContain(id);
    for (const id of ['minecraft:shield', 'minecraft:red_banner', 'mypack:ruby', 'allay:wand']) expect(ids).toContain(id);
    const group = (id: string) => entries.find((e) => e.id === id)!.group;
    expect(group('minecraft:shield')).toBe('combat');
    expect(group('minecraft:red_banner')).toBe('colored');
    expect(group('minecraft:stone')).toBe('building');
    // 原版的组按 ITEM_GROUPS 的顺序连成一片，来源层的组跟在后面
    const order = entries.map((e) => (e.group.startsWith('layer:') ? ITEM_GROUPS.length : ITEM_GROUPS.indexOf(e.group as (typeof ITEM_GROUPS)[number])));
    expect(order).not.toContain(-1);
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

describe('T-PICK-4 资源包和默认包新增的单独分栏、标明来源', () => {
  const upper = layer('pack:top', 'pack', [item('toppack', 'star'), state('toppack', 'star_block')]);
  const stack = listStackCatalog([builtin, vanilla, pack, upper]);
  // 资源面板的层列表（从下往上），名字是资源包的文件名
  const panel = [
    { id: 'builtin', kind: 'builtin', name: 'builtin' },
    { id: 'vanilla:26.1.2', kind: 'vanilla', name: '26.1.2' },
    { id: 'pack:abc', kind: 'pack', name: 'Ruby Pack.zip' },
    { id: 'pack:top', kind: 'pack', name: 'Star Pack' },
  ];

  it('不是原版的物品按来源层成组、带来源；原版和资源包覆盖原版的仍在原版的组里', () => {
    const entries = buildItemEntries(stack, tables);
    const of = (id: string) => entries.find((e) => e.id === id)!;
    expect(of('mypack:ruby')).toMatchObject({ group: layerGroupKey('pack:abc'), origin: 'pack' });
    expect(of('oldpack:gem')).toMatchObject({ group: layerGroupKey('pack:abc'), origin: 'pack' });
    expect(of('toppack:star')).toMatchObject({ group: layerGroupKey('pack:top'), origin: 'pack' });
    expect(of('allay:wand')).toMatchObject({ group: layerGroupKey('builtin'), origin: 'builtin' });
    expect(of('minecraft:shield')).toMatchObject({ group: 'combat', origin: 'vanilla' });
    // 只在应用目录里、资源栈清单里没有的也算原版
    const onlyInDirectory = Object.keys(ITEMS).find((id) => !stack.items.some((e) => e.id === id))!;
    expect(of(onlyInDirectory)).toMatchObject({ origin: 'vanilla' });
    expect(of(onlyInDirectory).group.startsWith('layer:')).toBe(false);
    // 同一来源层的条目按 ID 排
    const ruby = entries.filter((e) => e.group === layerGroupKey('pack:abc')).map((e) => e.id);
    expect(ruby).toEqual([...ruby].sort());
  });

  it('方块同样按来源层成组，排在方块面板的大类后面', () => {
    const entries = buildBlockEntries(stack, tables);
    const ids = entries.map((e) => e.id);
    expect(entries.find((e) => e.id === 'mypack:ruby_block')).toMatchObject({ group: layerGroupKey('pack:abc'), origin: 'pack' });
    expect(entries.find((e) => e.id === 'toppack:star_block')).toMatchObject({ group: layerGroupKey('pack:top'), origin: 'pack' });
    expect(entries.find((e) => e.id === 'minecraft:torch')!.origin).toBe('vanilla');
    const firstLayer = entries.findIndex((e) => e.group.startsWith('layer:'));
    expect(entries.slice(firstLayer).every((e) => e.group.startsWith('layer:'))).toBe(true);
    expect(ids.indexOf('minecraft:torch')).toBeLessThan(firstLayer);
  });

  it('来源组：最上面的资源包在前、默认包垫底，组名是包名（默认包用给的两种语言名），没有条目的层不列', () => {
    const items = buildItemEntries(stack, tables);
    expect(sourceGroups(items, panel, '默认资源包')).toEqual([
      { key: 'layer:pack:top', label: 'Star Pack', source: true },
      { key: 'layer:pack:abc', label: 'Ruby Pack.zip', source: true },
      { key: 'layer:builtin', label: '默认资源包', source: true },
    ]);
    // 方块里默认包没有新增的：不列默认包一组
    expect(sourceGroups(buildBlockEntries(stack, tables), panel, 'Default pack').map((g) => g.key)).toEqual(['layer:pack:top', 'layer:pack:abc']);
    // 没有资源栈清单时没有来源组
    expect(sourceGroups(buildItemEntries(null, null), panel, 'Default pack')).toEqual([]);
  });

  it('清单里有、层列表里还没有的层（两边没同步）也成组，组名退到层 id，条目不会消失', () => {
    const items = buildItemEntries(stack, tables);
    const groups = sourceGroups(items, panel.slice(0, 3), 'Default pack');
    expect(groups.map((g) => g.key)).toEqual(['layer:pack:abc', 'layer:builtin', 'layer:pack:top']);
    expect(groups.at(-1)).toEqual({ key: 'layer:pack:top', label: 'pack:top', source: true });
  });

  it('资源包自己命名空间的名字（packs）：游戏的语言表找不到时取它，两种语言各取各的', () => {
    const withPacks = { zh: null, en: null, packs: { zh: { 'item.allay.wand': '法杖' }, en: { 'item.allay.wand': 'Wand', 'block.toppack.star_block': 'Star Block' } } };
    expect(entryNames('allay:wand', 'item', withPacks)).toEqual({ 'zh-CN': '法杖', en: 'Wand' });
    expect(entryNames('toppack:star_block', 'block', withPacks)).toEqual({ 'zh-CN': 'Star Block', en: 'Star Block' });
    // 游戏的语言表里有同名键时游戏的优先
    expect(entryNames('allay:wand', 'item', { ...withPacks, zh: { 'item.allay.wand': '魔杖' } })['zh-CN']).toBe('魔杖');
  });

  it('资源包名字表的键：只收非原版命名空间的 item.<ns>.、block.<ns>.；游戏语言表的白名单不跟着放宽', () => {
    expect(isPackNameKey('item.allay.dungeons.icons.soul')).toBe(true);
    expect(isPackNameKey('block.mypack.ruby_block')).toBe(true);
    expect(isPackNameKey('item.minecraft.diamond')).toBe(false);
    expect(isPackNameKey('item.')).toBe(false);
    expect(isPackNameKey('advancements.story.root')).toBe(false);
    expect(isGameLangKey('item.allay.dungeons.icons.soul')).toBe(false);
    // 跨进程的 zod 校验：packs 可省；坏掉的一份变 null，不连累别的
    expect(GameLangSchema.parse({ zh: null, en: null })).toEqual({ zh: null, en: null });
    expect(GameLangSchema.parse({ zh: null, en: null, packs: { zh: { 'advancements.x': 'y' }, en: { 'item.allay.wand': 'Wand' } } }).packs).toEqual({ zh: null, en: { 'item.allay.wand': 'Wand' } });
  });
});
