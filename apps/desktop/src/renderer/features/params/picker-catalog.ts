// 物品、方块选择器的条目（docs/03-assets.md 3.7.2）：资源栈里的全部物品和方块（主进程 resources.catalog 现算的清单），
// 加上应用自带的目录（没有原版素材时只剩它们，和以前一样）。名字取游戏的语言表（按界面语言），取不到依次退到应用的名称表、
// 另一种语言、ID 拼的名字。物品按创造模式物品栏的标签页分组、按标签页里的顺序排；方块按结构编辑器方块面板的大类分组和排序。
// 纯函数，单元测试直接测。
import { BLOCKS, CREATIVE_CATEGORY_TABS, creativeTabItems, ITEMS, NAMES, type StackCatalog } from '@allay/assets';
import type { CatalogEntry } from '@allay/ui/editor';
import type { GameLang } from '../../../shared/resources';
import { BLOCK_CATEGORIES, blockCategory, creativeSortKey, isPlaceable } from '../structure-editor/blocks';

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
  const zh = tables?.zh;
  const en = tables?.en;
  return {
    'zh-CN': find(zh) ?? NAMES[id]?.['zh-CN'] ?? find(en) ?? pretty(id),
    en: find(en) ?? NAMES[id]?.en ?? find(zh) ?? pretty(id),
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

/** 物品选择器的条目：资源栈里的物品和物品目录的并集，按标签页分组排序 */
export function buildItemEntries(stack: StackCatalog | null, tables: GameLang | null): CatalogEntry[] {
  const ids = new Set<string>(Object.keys(ITEMS));
  for (const e of stack?.items ?? []) if (!HIDDEN_ITEMS.has(e.id)) ids.add(e.id);
  const order = creativeIndex();
  const keyOf = (id: string): [number, number] => order.get(id) ?? [ITEM_GROUPS.length - 1, 0];
  return [...ids]
    .sort((a, b) => {
      const [ta, ia] = keyOf(a);
      const [tb, ib] = keyOf(b);
      return ta - tb || ia - ib || byId(a, b);
    })
    .map((id) => ({ id, names: entryNames(id, 'item', tables), group: ITEM_GROUPS[keyOf(id)[0]]! }));
}

/** 方块选择器的条目：资源栈里的方块状态和方块目录的并集（去掉不给放的），按大类分组排序 */
export function buildBlockEntries(stack: StackCatalog | null, tables: GameLang | null): CatalogEntry[] {
  const ids = new Set<string>(Object.keys(BLOCKS));
  for (const e of stack?.blocks ?? []) ids.add(e.id);
  // 排序键每个方块只算一次（一千多个方块逐对现算要几十毫秒，会成为长任务）
  const keyed = [...ids].filter(isPlaceable).map((id) => {
    const group = blockCategory(id);
    return { id, group, key: [BLOCK_GROUPS.indexOf(group), ...creativeSortKey(id)] as const };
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
  return keyed.map(({ id, group }) => ({ id, names: entryNames(id, 'block', tables), group }));
}
