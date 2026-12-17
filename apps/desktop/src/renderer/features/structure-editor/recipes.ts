// 2 × 2 合成用的配方表。配方由主进程从用户自己游戏 jar 的原版层读出、展开好标签（recipes:list；仓库里不放配方），
// 渲染进程只留工作台类的配方，按资源栈的版本缓存一份：资源栈变了（换了版本、关了原版层）下次打开背包时重新取。
// 没有原版层时表是空的：合成格能放东西，但不出结果。
import { create } from 'zustand';
import type { Recipe } from '../../../shared/recipes';
import { currentStamp } from '../../stores/resourceStore';

export const useRecipes = create<{ recipes: readonly Recipe[] }>(() => ({ recipes: [] }));

let loadedFor: string | null = null;

/** 取配方表（同一个资源栈只取一次）；取不到时表留空 */
export async function loadRecipes(): Promise<void> {
  const stamp = currentStamp();
  if (loadedFor === stamp) return;
  loadedFor = stamp;
  try {
    const api = window.allay.recipes;
    if (!api) return;
    const list = await api.list();
    if (loadedFor !== stamp) return;
    useRecipes.setState({ recipes: list.recipes.filter((r) => r.type === 'crafting_shaped' || r.type === 'crafting_shapeless') });
  } catch {
    if (loadedFor === stamp) loadedFor = null;
    useRecipes.setState({ recipes: [] });
  }
}
