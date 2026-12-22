// 物品、方块选择器的条目（docs/03-assets.md 3.7.2）：资源栈里的全部物品和方块（主进程 resources.catalog 现算的清单），
// 加上应用自带的目录（没有原版素材时只剩它们，和以前一样）。名字取游戏的语言表（按界面语言），取不到依次退到应用的名称表、
// 另一种语言、ID 拼的名字。物品按创造模式物品栏的标签页分组、按标签页里的顺序排；方块按结构编辑器方块面板的大类分组和排序。
// 原版没有、资源包或默认包新增的物品和方块不进这些组，按来源层单独成组（组键 layer:<层 id>），排在原版的组后面。
// 纯函数，单元测试直接测。
import { BLOCKS, CREATIVE_CATEGORY_TABS, creativeTabItems, ITEMS, NAMES, type StackCatalog } from '@allay/assets';
import type { CatalogEntry, CatalogGroup } from '@allay/ui/editor';
import type { GameLang } from '../../../shared/resources';
import { BLOCK_CATEGORIES, blockCategory, creativeSortKey, isPlaceable } from '../structure-editor/blocks';

/** 字体参数里可选的游戏字体（资源栈里的字体 ID）；显示名在 editor.font.families 下 */
export const GAME_FONTS = ['minecraft:default', 'minecraft:uniform', 'minecraft:alt', 'minecraft:illageralt'] as const;

export const ITEM_GROUPS = [...CREATIVE_CATEGORY_TABS, 'other'] as const;
export type ItemGroup = (typeof ITEM_GROUPS)[number];
export const BLOCK_GROUPS = BLOCK_CATEGORIES;

/** 选择器里不列的物品：空气（物品定义有，但不是能拿的东西） */
const HIDDEN_ITEMS = new Set(['minecraft:air']);

/** 语言表的键：命名空间和路径之间、路径里的 / 都换成 .（游戏的 Util.makeDescriptionId） */
function langKey(kind: 'item' | 'block', id: string): string {
  const i = id.indexOf(':');
  return `${kind}.${id.slice(0, i)}.${id.slice(i + 1).replace(/\//g, '.')}`;
}

function pretty(id: string): string {
  const path = id.slice(id.indexOf(':') + 1);
  return path.slice(path.lastIndexOf('/') + 1).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * 一个条目两种语言的名字。物品先找 item.*、再找 block.*（方块物品的名字在 block.* 下），方块只找 block.*；
 * 这种语言的游戏语言表 → 应用的名称表 → 另一种语言的游戏语言表 → ID 拼的名字
 */
export function entryNames(id: string, kind: 'item' | 'block', tables: GameLang | null): CatalogEntry['names'] {
  const keys = kind === 'item' ? [langKey('item', id), langKey('block', id)] : [langKey('block', id)];
  const find = (table: Readonly<Record<string, string>> | null | undefined) => {
    for (const k of keys) {
      const v = table?.[k];
      if (v) return v;
    }
    return null;
  };
  // 游戏的语言表找不到时再找资源包自己命名空间的名字（资源包、默认包新增的物品）
  const zh = (): string | null => find(tables?.zh) ?? find(tables?.packs?.zh);
  const en = (): string | null => find(tables?.en) ?? find(tables?.packs?.en);
  return {
    'zh-CN': zh() ?? NAMES[id]?.['zh-CN'] ?? en() ?? pretty(id),
    en: en() ?? NAMES[id]?.en ?? zh() ?? pretty(id),
  };
}

/** 物品 → [标签页, 标签页里的位置]（第一个出现的地方） */
let creativeOrder: Map<string, [number, number]> | null = null;
function creativeIndex(): Map<string, [number, number]> {
  if (creativeOrder) return creativeOrder;
  const m = new Map<string, [number, number]>();
  CREATIVE_CATEGORY_TABS.forEach((tab, ti) => creativeTabItems(tab).forEach((s, i) => !m.has(s.id) && m.set(s.id, [ti, i])));
  creativeOrder = m;
  return m;
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 资源包、默认包新增条目的组键 */
export const layerGroupKey = (layerId: string) => `layer:${layerId}`;

/** 清单里不是原版的 ID → 来源层的组键和来源 */
function layerGroups(entries: StackCatalog['items'] | undefined): Map<string, { group: string; origin: 'builtin' | 'pack' }> {
  const m = new Map<string, { group: string; origin: 'builtin' | 'pack' }>();
  for (const e of entries ?? []) if (e.origin !== 'vanilla') m.set(e.id, { group: layerGroupKey(e.layer), origin: e.origin });
  return m;
}

/**
 * 来源层的组，按资源栈从上往下排（最上面的资源包在前，默认包垫底）；只列有条目的层。组名是资源包的名字（标明来自哪个包），
 * 默认包的名字由调用方给（两种语言）。layers 是资源栈从下往上的顺序（资源面板的 state.layers）。
 * 清单里有、资源面板的层列表里还没有的层（两边刚好不同步）也列出来，组名退到层 id，免得条目没组可进、从选择器里消失
 */
export function sourceGroups(
  entries: readonly CatalogEntry[],
  layers: readonly { id: string; kind: string; name: string }[],
  builtinLabel: string,
): CatalogGroup[] {
  const used = new Set(entries.filter((e) => e.origin === 'builtin' || e.origin === 'pack').map((e) => e.group));
  const out: CatalogGroup[] = [];
  for (const l of [...layers].reverse()) {
    const key = layerGroupKey(l.id);
    if (!used.delete(key)) continue;
    out.push({ key, label: l.kind === 'builtin' ? builtinLabel : l.name, source: true });
  }
  for (const key of used) out.push({ key, label: key.slice('layer:'.length), source: true });
  return out;
}

/** 物品选择器的条目：资源栈里的物品和物品目录的并集，按标签页分组排序；资源包、默认包新增的按来源层成组，排在最后 */
export function buildItemEntries(stack: StackCatalog | null, tables: GameLang | null): CatalogEntry[] {
  const ids = new Set<string>(Object.keys(ITEMS));
  for (const e of stack?.items ?? []) if (!HIDDEN_ITEMS.has(e.id)) ids.add(e.id);
  const order = creativeIndex();
  const fromLayer = layerGroups(stack?.items);
  const keyOf = (id: string): [number, number] => (fromLayer.has(id) ? [ITEM_GROUPS.length, 0] : (order.get(id) ?? [ITEM_GROUPS.length - 1, 0]));
  return [...ids]
    .sort((a, b) => {
      const [ta, ia] = keyOf(a);
      const [tb, ib] = keyOf(b);
      return ta - tb || ia - ib || byId(a, b);
    })
    .map((id) => {
      const src = fromLayer.get(id);
      return src ? { id, names: entryNames(id, 'item', tables), group: src.group, origin: src.origin } : { id, names: entryNames(id, 'item', tables), group: ITEM_GROUPS[keyOf(id)[0]]!, origin: 'vanilla' as const };
    });
}

/** 方块选择器的条目：资源栈里的方块状态和方块目录的并集（去掉不给放的），按大类分组排序 */
export function buildBlockEntries(stack: StackCatalog | null, tables: GameLang | null): CatalogEntry[] {
  const ids = new Set<string>(Object.keys(BLOCKS));
  for (const e of stack?.blocks ?? []) ids.add(e.id);
  const fromLayer = layerGroups(stack?.blocks);
  // 排序键每个方块只算一次（一千多个方块逐对现算要几十毫秒，会成为长任务）
  const keyed = [...ids].filter(isPlaceable).map((id) => {
    const src = fromLayer.get(id);
    const category = blockCategory(id);
    return { id, group: src?.group ?? category, origin: src?.origin ?? ('vanilla' as const), key: [src ? BLOCK_GROUPS.length : BLOCK_GROUPS.indexOf(category), ...creativeSortKey(id)] as const };
  });
  keyed.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) {
      const x = a.key[i]!;
      const y = b.key[i]!;
      if (x < y) return -1;
      if (x > y) return 1;
    }
    return 0;
  });
  return keyed.map(({ id, group, origin }) => ({ id, names: entryNames(id, 'block', tables), group, origin }));
}
