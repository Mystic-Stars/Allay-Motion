import { parseRecipe, RecipeTags } from '@allay/assets';
import type { RecipeList } from '../../shared/recipes';
import type { ZipArchive } from './zip';

const tagPrefixes = ['data/minecraft/tags/item/', 'data/minecraft/tags/items/'];
const recipePrefixes = ['data/minecraft/recipe/', 'data/minecraft/recipes/'];
export const RECIPE_PREFIXES = [...tagPrefixes, ...recipePrefixes];
const MAX_FILES = 8192;
const MAX_BYTES = 128 * 1024;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_EXPANDED_ITEMS = 250_000;

/** 仅从当前基底的 jar 读取。先建标签表，再逐个解析配方；新旧目录里同名时优先单数目录。 */
export async function readRecipeList(jar: Pick<ZipArchive, 'list' | 'read'>, version: string): Promise<RecipeList> {
  const tags = new RecipeTags();
  const recipes: RecipeList['recipes'] = [];
  let files = 0;
  let totalBytes = 0;
  let expandedItems = 0;
  let skipped = 0;
  const limited = (): RecipeList => ({ version, recipes: [], skipped, reason: 'limit-exceeded' });
  for (const prefixes of [tagPrefixes, recipePrefixes]) {
    const seen = new Set<string>();
    for (const dir of prefixes) {
      for (const path of jar.list(dir)) {
        const relative = path.slice(dir.length);
        if (!/^[a-z0-9_./-]+\.json$/.test(relative)) continue;
        if (++files > MAX_FILES) return limited();
        const id = 'minecraft:' + relative.slice(0, -5);
        if (seen.has(id)) continue;
        seen.add(id);
        const bytes = await jar.read(path, MAX_BYTES).catch(() => null);
        let raw: unknown = null;
        if (bytes) {
          totalBytes += bytes.byteLength;
          if (totalBytes > MAX_TOTAL_BYTES) return limited();
          try {
            raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
          } catch {
            // 留为 null，和读不出的文件走同一条跳过路径。
          }
        }
        if (prefixes === tagPrefixes) {
          tags.add(id, raw);
          continue;
        }
        const recipe = parseRecipe(id, raw, tags);
        if (!recipe) {
          skipped++;
          continue;
        }
        const inputs = recipe.type === 'crafting_shaped' ? Object.values(recipe.key) : recipe.inputs;
        for (const input of inputs) expandedItems += input.length;
        if (expandedItems > MAX_EXPANDED_ITEMS) return limited();
        recipes.push(recipe);
      }
    }
  }
  return { version, recipes, skipped };
}
