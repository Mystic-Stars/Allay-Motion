// 光影选项的显示（2026-12-16）：光影包自带的 lang 文案、screen.* 分组、搜索。纯逻辑，不碰界面和引擎。
// lang 的键沿用 OptiFine / Iris 的写法：option.<名>、option.<名>.comment、value.<名>.<值>、prefix.<名>、suffix.<名>、
// screen.<名>、screen.<名>.comment、profile.<名>、profile.comment。语言键是小写的 en_us、zh_cn。

/** 选项定义里这里用到的部分（与 ShaderOptionsInfo['options'][number] 兼容） */
export interface OptionDefLike {
  name: string;
  values: readonly string[];
  defaultValue: string;
  description?: string | undefined;
}

export type ShaderLang = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** 应用的语言 → 光影包 lang 的键：zh-CN → zh_cn，en → en_us */
export function langKey(locale: string): string {
  const lower = locale.toLowerCase().replace(/-/g, '_');
  if (lower === 'en') return 'en_us';
  if (lower === 'zh' || lower === 'zh_hans') return 'zh_cn';
  return lower;
}

/** 去掉 Minecraft 的 § 格式码（光影包常用它给标题上色） */
function plain(text: string): string {
  return text.replace(/§[0-9a-fk-or]/gi, '').trim();
}

export interface ShaderLabels {
  option(name: string): string;
  optionComment(def: OptionDefLike): string | undefined;
  value(def: OptionDefLike, value: string): string;
  screen(name: string): string;
  screenComment(name: string): string | undefined;
  profile(name: string): string;
  profileComment(): string | undefined;
}

/** 按当前语言取文案：先当前语言，再 en_us，都没有时用原名 */
export function shaderLabels(lang: ShaderLang | undefined, locale: string): ShaderLabels {
  const tables: Readonly<Record<string, string>>[] = [];
  const want = langKey(locale);
  for (const key of [want, 'en_us']) {
    const table = lang && Object.hasOwn(lang, key) ? lang[key] : undefined;
    if (table && !tables.includes(table)) tables.push(table);
  }
  const get = (key: string): string | undefined => {
    for (const table of tables) {
      if (Object.hasOwn(table, key)) {
        const text = plain(table[key]!);
        if (text) return text;
      }
    }
    return undefined;
  };
  return {
    option: (name) => get(`option.${name}`) ?? name,
    optionComment: (def) => get(`option.${def.name}.comment`) ?? (def.description ? plain(def.description) || undefined : undefined),
    value: (def, value) => {
      const named = get(`value.${def.name}.${value}`);
      if (named) return named;
      return `${get(`prefix.${def.name}`) ?? ''}${value}${get(`suffix.${def.name}`) ?? ''}`;
    },
    screen: (name) => get(`screen.${name}`) ?? name,
    screenComment: (name) => get(`screen.${name}.comment`),
    profile: (name) => get(`profile.${name}`) ?? name,
    profileComment: () => get('profile.comment'),
  };
}

export type ScreenNode<D extends OptionDefLike = OptionDefLike> =
  | { kind: 'option'; def: D }
  | { kind: 'screen'; name: string; path: string; items: ScreenNode<D>[] };

/** 分组最多嵌套几层（防止光影包写出很深的链） */
const MAX_SCREEN_DEPTH = 8;
/** 没写进任何分组的选项放进这个分组；名字带空格，不会和 screen.<名字> 撞名 */
export const OTHER_SCREEN = ' other';

/**
 * 按 screen / screen.<名字> 把选项排成分组树。只声明了子页时按声明顺序列出分组，没有布局时按平铺列表显示。
 * [名字] 是子分组，* 是其余没写到的选项，<empty> 和 <profile> 在这里不占位（预设在列表上方单独选）。
 * 每个子页只展开一次，避免重复引用或环造成指数增长。未能排进分组的选项仍可从“其他”进入。
 */
export function screenTree<D extends OptionDefLike>(defs: readonly D[], screens: Readonly<Record<string, readonly string[]>>): ScreenNode<D>[] | null {
  const names = Object.keys(screens);
  if (!names.length) return null;
  const byName = new Map(defs.map((d) => [d.name, d]));
  const listed = new Set<string>();
  for (const tokens of Object.values(screens)) for (const token of tokens) if (byName.has(token)) listed.add(token);
  const placed = new Set<string>();
  const visited = new Set<string>();
  let starUsed = false;
  const build = (tokens: readonly string[], depth: number): ScreenNode<D>[] => {
    const out: ScreenNode<D>[] = [];
    const seen = new Set<string>();
    for (const token of tokens) {
      if (seen.has(token)) continue;
      seen.add(token);
      if (token === '<empty>' || token === '<profile>') continue;
      if (token === '*') {
        if (starUsed) continue;
        starUsed = true;
        for (const d of defs) {
          if (listed.has(d.name)) continue;
          placed.add(d.name);
          out.push({ kind: 'option', def: d });
        }
        continue;
      }
      const sub = /^\[(.+)\]$/.exec(token);
      if (sub) {
        const child = sub[1]!;
        if (!Object.hasOwn(screens, child) || visited.has(child) || depth >= MAX_SCREEN_DEPTH) continue;
        visited.add(child);
        const items = build(screens[child]!, depth + 1);
        if (items.length > 0) out.push({ kind: 'screen', name: child, path: `[${child}]`, items });
        continue;
      }
      const def = byName.get(token);
      if (def) {
        placed.add(def.name);
        out.push({ kind: 'option', def });
      }
    }
    return out;
  };
  const root = build(screens[''] ?? names.map((name) => `[${name}]`), 0);
  const rest = defs.filter((d) => !placed.has(d.name));
  if (rest.length > 0) root.push({ kind: 'screen', name: OTHER_SCREEN, path: `/${OTHER_SCREEN}`, items: rest.map((def) => ({ kind: 'option', def })) });
  return root;
}

/** 一个分组里（含子分组）的全部选项名，去重 */
export function screenOptions<D extends OptionDefLike>(items: readonly ScreenNode<D>[]): D[] {
  const out = new Map<string, D>();
  const walk = (nodes: readonly ScreenNode<D>[]) => {
    for (const n of nodes) {
      if (n.kind === 'option') out.set(n.def.name, n.def);
      else walk(n.items);
    }
  };
  walk(items);
  return [...out.values()];
}

/** 每个选项第一次出现的分组路径（分组名的列表），搜索结果里用来写“在哪个分组” */
export function screenPaths<D extends OptionDefLike>(tree: readonly ScreenNode<D>[] | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (nodes: readonly ScreenNode<D>[], trail: string[]) => {
    for (const n of nodes) {
      if (n.kind === 'option') {
        if (!out.has(n.def.name)) out.set(n.def.name, trail);
      } else walk(n.items, [...trail, n.name]);
    }
  };
  if (tree) walk(tree, []);
  return out;
}

/** 搜索：每个词都要出现在原名、显示名或说明里（不分大小写） */
export function searchOptions<D extends OptionDefLike>(defs: readonly D[], query: string, labels: ShaderLabels): D[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...defs];
  return defs.filter((d) => {
    const hay = [d.name, labels.option(d.name), labels.optionComment(d) ?? ''].join('\n').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
