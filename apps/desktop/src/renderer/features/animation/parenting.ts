// 父级的候选（检查器的下拉框和拾取连线共用）：不是自己、不是自己的子孙、不是调整层；在整组合成里编辑时只能选这个组和组里的图层
import { descendants } from '../../../shared/animation/layers';
import type { AnimationDoc } from '../../../shared/animation/schema';

export function canParent(doc: AnimationDoc | undefined, layer: string, parent: string, inside: string | null): boolean {
  if (!doc || parent === layer) return false;
  const target = doc.layers.find((l) => l.id === parent);
  if (!target || target.type === 'adjust') return false;
  if (descendants(doc, layer).includes(parent)) return false;
  return !inside || parent === inside || descendants(doc, inside).includes(parent);
}
