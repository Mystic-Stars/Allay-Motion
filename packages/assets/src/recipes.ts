// 原版配方和物品标签的 JSON 边界。每个原料格归一化成可选物品 ID 的集合。
import { z } from 'zod';
import { normalizeResourceId } from './ids';

export interface RecipeResult {
  id: string;
  count: number;
}

export type Recipe = { id: string } & (
  | { type: 'crafting_shaped'; pattern: string[]; key: Record<string, string[]>; result: RecipeResult }
  | { type: 'crafting_shapeless' | 'crafting_transmute' | 'smithing' | 'smithing_transform' | 'smelting' | 'blasting' | 'smoking' | 'campfire_cooking' | 'stonecutting'; inputs: string[][]; result: RecipeResult }
  | { type: 'smithing_trim'; inputs: string[][]; result: null }
);

const itemId = z.string().max(256).transform((v, ctx) => {
  const id = normalizeResourceId(v);
  if (id) return id;
  ctx.addIssue({ code: 'custom', message: 'invalid item id' });
  return z.NEVER;
});
const tagRef = itemId.transform((id) => '#' + id);
const ref = z.union([z.string().startsWith('#').transform((s) => s.slice(1)).pipe(tagRef), itemId]);
const alternative = z.union([ref, z.object({ item: itemId }).transform((v) => v.item), z.object({ tag: tagRef }).transform((v) => v.tag)]);
const ingredient = z.union([alternative.transform((v) => [v]), z.array(alternative).min(1).max(1024)]);
const count = z.int().min(1).max(64);
const result = z.union([
  itemId.transform((id) => ({ id, count: 1 })),
  z.object({ id: itemId, count: count.default(1) }),
  z.object({ item: itemId, count: count.default(1) }).transform((v) => ({ id: v.item, count: v.count })),
]);
const tagFile = z.object({ values: z.array(z.union([
  ref.transform((id) => ({ id, required: true })), z.object({ id: ref, required: z.boolean().default(true) }),
])).max(4096) });
const shaped = z.object({
  pattern: z.array(z.string().min(1).max(3)).min(1).max(3),
  key: z.record(z.string().length(1).refine((s) => s !== ' '), ingredient), result,
});
const shapeless = z.object({ ingredients: z.array(ingredient).min(1).max(9), result });
const transmute = z.object({ input: ingredient, material: ingredient, result });
const smithing = z.object({ base: ingredient, addition: ingredient, result });
const trim = z.object({ template: ingredient, base: ingredient, addition: ingredient });
const transform = trim.extend({ result });
const cooking = z.object({ ingredient, result, count: count.optional() });
const header = z.object({ type: z.string().max(128) });

/** 缓存已展开的标签。必需引用缺失、循环或超限时整个标签不可用。 */
export class RecipeTags {
  private readonly definitions = new Map<string, z.infer<typeof tagFile>['values']>();
  private readonly resolved = new Map<string, string[] | null>();
  private cachedItems = 0;

  add(id: string, raw: unknown): void {
    const parsed = tagFile.safeParse(raw);
    if (parsed.success) this.definitions.set(id, parsed.data.values);
  }

  private expand(id: string, visiting: Set<string>): string[] | null {
    const cached = this.resolved.get(id);
    if (cached !== undefined) return cached;
    const values = this.definitions.get(id);
    if (!values || visiting.has(id)) return null;
    if (visiting.size >= 64) throw new Error('标签嵌套过深');
    visiting.add(id);
    const items = new Set<string>();
    for (const v of values) {
      if (!v.id.startsWith('#')) {
        items.add(v.id);
      } else {
        const child = v.id.slice(1);
        if (!v.required && !this.definitions.has(child)) continue;
        const members = this.expand(child, visiting);
        if (members === null) {
          this.resolved.set(id, null);
          visiting.delete(id);
          return null;
        }
        for (const member of members) items.add(member);
      }
      if (items.size > 4096 || this.cachedItems + items.size > 250_000) {
        this.resolved.set(id, null);
        visiting.delete(id);
        return null;
      }
    }
    visiting.delete(id);
    const expanded = [...items];
    this.cachedItems += expanded.length;
    this.resolved.set(id, expanded);
    return expanded;
  }

  ingredient(refs: string[]): string[] {
    const items = new Set<string>();
    for (const id of new Set(refs)) {
      if (id.startsWith('#')) {
        for (const item of this.expand(id.slice(1), new Set()) ?? []) items.add(item);
      } else items.add(id);
      if (items.size > 4096) throw new Error('原料候选过多');
    }
    if (!items.size) throw new Error('原料没有可用物品');
    return [...items];
  }
}

/** 去除图案外围的空行空列，内部空格保留，匹配时必须为空格。 */
function trimPattern(rows: string[]): string[] {
  const width = rows[0]!.length;
  if (rows.some((row) => row.length !== width)) throw new Error('图案行宽不同');
  const top = rows.findIndex((row) => /[^ ]/.test(row));
  if (top < 0) throw new Error('空图案');
  const pattern = rows.slice(top, rows.findLastIndex((row) => /[^ ]/.test(row)) + 1);
  let left = 0;
  let right = width;
  while (pattern.every((row) => row[left] === ' ')) left++;
  while (pattern.every((row) => row[right - 1] === ' ')) right--;
  return pattern.map((row) => row.slice(left, right));
}

export function parseRecipe(id: string, raw: unknown, tags: RecipeTags): Recipe | null {
  try {
    const type = header.parse(raw).type.replace(/^minecraft:/, '');
    const expand = (refs: string[]) => tags.ingredient(refs);
    switch (type) {
      case 'crafting_shaped': {
        const data = shaped.parse(raw);
        const pattern = trimPattern(data.pattern);
        const symbols = new Set(pattern.join('').replaceAll(' ', ''));
        if (symbols.size !== Object.keys(data.key).length || [...symbols].some((s) => !Object.hasOwn(data.key, s))) return null;
        const key = Object.fromEntries([...symbols].map((s) => [s, expand(data.key[s]!)]));
        return { id, type, pattern, key, result: data.result };
      }
      case 'crafting_shapeless': {
        const data = shapeless.parse(raw);
        return { id, type, inputs: data.ingredients.map(expand), result: data.result };
      }
      case 'crafting_transmute': {
        const data = transmute.parse(raw);
        return { id, type, inputs: [data.input, data.material].map(expand), result: data.result };
      }
      case 'smithing': {
        const data = smithing.parse(raw);
        return { id, type, inputs: [data.base, data.addition].map(expand), result: data.result };
      }
      case 'smithing_trim': {
        const data = trim.parse(raw);
        return { id, type, inputs: [data.template, data.base, data.addition].map(expand), result: null };
      }
      case 'smithing_transform': {
        const data = transform.parse(raw);
        return { id, type, inputs: [data.template, data.base, data.addition].map(expand), result: data.result };
      }
      case 'smelting': case 'blasting': case 'smoking': case 'campfire_cooking': case 'stonecutting': {
        const data = cooking.parse(raw);
        return { id, type, inputs: [expand(data.ingredient)], result: { ...data.result, count: data.count ?? data.result.count } };
      }
      default: return null;
    }
  } catch {
    return null;
  }
}
