// 选择器的完整清单（docs/03-assets.md 3.7.2）：资源栈里有哪些物品和方块，各自来自哪一层。
// 清单不进仓库：运行时按各层的文件列表现算（物品定义 assets/<ns>/items/<path>.json、方块状态 assets/<ns>/blockstates/<path>.json）。
// 纯逻辑；主进程按资源栈调用，渲染进程只拿结果。
import { z } from 'zod';
import type { LayerKind } from './stack';

/** 列清单只要层的这几样（主进程的层对象满足它） */
export interface CatalogLayer {
  id: string;
  kind: LayerKind;
  enabled: boolean;
  list(prefix: string): string[];
}

/**
 * 一个 ID 来自哪儿：
 * - vanilla：原版层里有（资源包覆盖了也算原版）；
 * - builtin：原版层里没有、本项目的默认包里有（命名空间 allay 的自建物品）；
 * - pack：只有用户资源包里有，layer 是提供它的最上面那个包
 */
export const CatalogOriginSchema = z.enum(['vanilla', 'builtin', 'pack']);
export type CatalogOrigin = z.infer<typeof CatalogOriginSchema>;

const Id = z.string().regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/).max(256);
export const StackCatalogEntrySchema = z.strictObject({ id: Id, origin: CatalogOriginSchema, layer: z.string().min(1).max(512) });
export type StackCatalogEntry = z.infer<typeof StackCatalogEntrySchema>;

/** 每种最多列这么多（原版 26.1.2 约 1500 个物品、1170 个方块状态；资源包可以加，但不能让列表无限长） */
export const MAX_STACK_CATALOG_ENTRIES = 20_000;
export const StackCatalogSchema = z.strictObject({
  items: z.array(StackCatalogEntrySchema).max(MAX_STACK_CATALOG_ENTRIES),
  blocks: z.array(StackCatalogEntrySchema).max(MAX_STACK_CATALOG_ENTRIES),
});
export type StackCatalog = z.infer<typeof StackCatalogSchema>;

const ITEM_DEF = /^assets\/([a-z0-9_.-]+)\/items\/([a-z0-9_./-]+)\.json$/;
const ITEM_MODEL = /^assets\/([a-z0-9_.-]+)\/models\/item\/([a-z0-9_./-]+)\.json$/;
const BLOCKSTATE = /^assets\/([a-z0-9_.-]+)\/blockstates\/([a-z0-9_./-]+)\.json$/;

function idsOf(paths: readonly string[], re: RegExp, skip?: (ns: string) => boolean): string[] {
  const out: string[] = [];
  for (const p of paths) {
    const m = re.exec(p);
    if (m && !skip?.(m[1]!)) out.push(`${m[1]}:${m[2]}`);
  }
  return out;
}

/**
 * 一层里的物品：物品定义（1.21.4 起）。旧格式没有物品定义的命名空间退到 models/item 下的模型（同引擎的退路）；
 * 原版层的 models/item 里有很多不是物品的子模型（拉弓的几帧这些），所以原版只认物品定义，或者 vanillaItems 给的清单
 */
export function layerItemIds(layer: Pick<CatalogLayer, 'kind' | 'list'>, vanillaItems: ReadonlySet<string> | null = null): string[] {
  const paths = layer.list('assets/');
  const defs = idsOf(paths, ITEM_DEF);
  const withDefs = new Set(defs.map((id) => id.slice(0, id.indexOf(':'))));
  if (layer.kind === 'vanilla') {
    if (defs.length > 0 || !vanillaItems) return defs;
    return idsOf(paths, ITEM_MODEL).filter((id) => vanillaItems.has(id));
  }
  // 子文件夹里的是别的模型引用的零件（拿在手里的样子、几帧动画），不是物品：物品定义也只认直接下属的文件
  return [...defs, ...idsOf(paths, ITEM_MODEL, (ns) => withDefs.has(ns)).filter((id) => !id.includes('/'))];
}

export function layerBlockIds(layer: Pick<CatalogLayer, 'list'>): string[] {
  return idsOf(layer.list('assets/'), BLOCKSTATE);
}

function merge(layers: readonly CatalogLayer[], idsOfLayer: (layer: CatalogLayer) => readonly string[]): StackCatalogEntry[] {
  const found = new Map<string, StackCatalogEntry>();
  const rank: Record<CatalogOrigin, number> = { vanilla: 3, builtin: 2, pack: 1 };
  // 按 原版 > 默认包 > 资源包 的顺序扫，同一种来源里从上往下：先见到的定归属。
  // 上限按这个顺序填，资源包再多也挤不掉原版和默认包的条目
  const order = layers
    .map((layer, i) => ({ layer, i }))
    .filter(({ layer }) => layer.enabled)
    .sort((a, b) => rank[b.layer.kind] - rank[a.layer.kind] || b.i - a.i);
  for (const { layer } of order) {
    for (const id of idsOfLayer(layer)) {
      if (found.has(id) || found.size >= MAX_STACK_CATALOG_ENTRIES) continue;
      found.set(id, { id, origin: layer.kind, layer: layer.id });
    }
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** layers 从下到上（同资源栈） */
export function listStackCatalog(layers: readonly CatalogLayer[], vanillaItems: ReadonlySet<string> | null = null): StackCatalog {
  return {
    items: merge(layers, (l) => layerItemIds(l, vanillaItems)),
    blocks: merge(layers, layerBlockIds),
  };
}
