import type { Recipe, RecipeResult } from '@allay/assets';

export type { Recipe, RecipeResult };
export interface RecipeList {
  version: string | null;
  recipes: Recipe[];
  skipped: number;
  reason?: 'no-vanilla' | 'limit-exceeded';
}

/** 对每个原料分配不同的格子。标签与单一物品重叠时，允许先前的原料换到另一个格子。 */
function matchesShapeless(items: string[], inputs: string[][]): boolean {
  if (items.length !== inputs.length) return false;
  const owners = new Map<number, number>();
  function assign(input: number, seen: Set<number>): boolean {
    for (let i = 0; i < items.length; i++) {
      if (seen.has(i) || !inputs[input]!.includes(items[i]!)) continue;
      seen.add(i);
      const owner = owners.get(i);
      if (owner === undefined || assign(owner, seen)) {
        owners.set(i, input);
        return true;
      }
    }
    return false;
  }
  return inputs.every((_, i) => assign(i, new Set()));
}

/** 从左到右逐行排列的 4 或 9 格。每个非空格消耗一个原料，堆叠数量不参与匹配。 */
export function matchCrafting(grid: readonly (string | { id: string; count?: number } | null)[], recipes: readonly Recipe[]): RecipeResult | null {
  if (grid.length !== 4 && grid.length !== 9) return null;
  const side = Math.sqrt(grid.length);
  const cells = grid.map((slot) => typeof slot === 'string' ? slot : slot?.id ?? null);
  const items = cells.filter((id): id is string => id !== null);
  if (!items.length) return null;
  let left = side;
  let right = 0;
  let top = side;
  let bottom = 0;
  cells.forEach((item, i) => {
    if (item === null) return;
    const x = i % side, y = Math.floor(i / side);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  });
  for (const recipe of recipes) {
    if (recipe.type === 'crafting_shapeless' && matchesShapeless(items, recipe.inputs)) return recipe.result;
    if (recipe.type !== 'crafting_shaped') continue;
    if (recipe.pattern.length !== bottom - top + 1 || recipe.pattern[0]?.length !== right - left + 1) continue;
    for (const mirror of [false, true]) {
      const matches = recipe.pattern.every((row, y) => [...row].every((symbol, x) => {
        const item = cells[(top + y) * side + (mirror ? right - x : left + x)];
        return symbol === ' ' ? item === null : item != null && recipe.key[symbol]!.includes(item);
      }));
      if (matches) return recipe.result;
    }
  }
  return null;
}
