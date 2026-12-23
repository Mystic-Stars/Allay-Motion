// 结构选择器的列表逻辑（docs/structures.md 6.4），纯函数，单元测试直接测。
// 原版结构按 ID 路径的第一段分组（trial_chambers、village…），组名的两种语言在 i18n 的 editor.structure.groups 下；
// 认不出的组原样显示路径段。搜索按空格分词，每个词都要出现在 ID、文件名或组名（两种语言）里。

export interface StructureEntry {
  id: string;
  /** 分组键：原版是路径第一段（根目录下的文件是 ''），用户导入的是 'user' */
  group: string;
  /** 组内的子路径（village 的 plains/houses），根下的为空 */
  sub: string;
  /** 显示名：原版是文件名，用户导入的是导入时的名字 */
  name: string;
  size?: readonly [number, number, number];
  solid?: number;
  unknown?: number;
}

export interface UserStructureView {
  id: string;
  name: string;
  size: readonly [number, number, number];
  solid: number;
  unknown?: number;
}

/** 原版结构 ID → 条目 */
export function vanillaEntry(id: string): StructureEntry {
  const path = id.startsWith('minecraft:') ? id.slice('minecraft:'.length) : id;
  const parts = path.split('/');
  const name = parts[parts.length - 1] ?? path;
  if (parts.length === 1) return { id, group: '', sub: '', name };
  return { id, group: parts[0]!, sub: parts.slice(1, -1).join('/'), name };
}

export function userEntry(s: UserStructureView): StructureEntry {
  return { id: s.id, group: 'user', sub: '', name: s.name, size: s.size, solid: s.solid, unknown: s.unknown ?? 0 };
}

export interface StructureGroupView {
  key: string;
  label: string;
  entries: StructureEntry[];
}

/** 搜索：空格分词，每个词都要出现在 ID、显示名、子路径或组名里（不分大小写） */
export function matchesStructure(entry: StructureEntry, groupLabels: readonly string[], query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [entry.id, entry.name, entry.sub, entry.group, ...groupLabels].join('\n').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * 分组并过滤：用户导入的在最前；原版各组按组名的字母序，根目录下的单个文件（empty 等）归“其他”放最后；
 * 组内按子路径、名字排序。groupLabel(key) 给出组名（界面语言），altLabels(key) 给出另一种语言的组名（搜索用）
 */
export function groupStructures(
  vanillaIds: readonly string[],
  user: readonly UserStructureView[],
  query: string,
  groupLabel: (key: string) => string,
  altLabels: (key: string) => readonly string[] = () => [],
): StructureGroupView[] {
  const groups = new Map<string, StructureEntry[]>();
  const add = (e: StructureEntry) => {
    const labels = [groupLabel(e.group), ...altLabels(e.group)];
    if (!matchesStructure(e, labels, query)) return;
    let list = groups.get(e.group);
    if (!list) groups.set(e.group, (list = []));
    list.push(e);
  };
  for (const s of user) add(userEntry(s));
  for (const id of vanillaIds) add(vanillaEntry(id));
  const keys = [...groups.keys()].sort((a, b) => {
    const rank = (k: string) => (k === 'user' ? 0 : k === '' ? 2 : 1);
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  return keys.map((key) => ({
    key,
    label: groupLabel(key),
    entries: groups.get(key)!.sort((a, b) => (key === 'user' ? 0 : a.sub.localeCompare(b.sub) || a.name.localeCompare(b.name, undefined, { numeric: true }))),
  }));
}

/** 原版各组的键（i18n 里有组名的）；26.1.2 的 jar 里一共这 14 组，核对过 */
export const KNOWN_STRUCTURE_GROUPS = [
  'ancient_city',
  'bastion',
  'end_city',
  'fossil',
  'igloo',
  'nether_fossils',
  'pillager_outpost',
  'ruined_portal',
  'shipwreck',
  'trail_ruins',
  'trial_chambers',
  'underwater_ruin',
  'village',
  'woodland_mansion',
] as const;
