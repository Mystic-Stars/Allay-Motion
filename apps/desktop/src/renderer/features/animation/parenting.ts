// 父级的候选（检查器的下拉框和拾取连线共用）：不是自己、不是自己的子孙、不是调整层；在整组合成里编辑时只能选这个组和组里的图层
import { descendants } from '../../../shared/animation/layers';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';

/** 先找好这个图层和打开的合成的子孙，再逐个判断：列候选时每个图层只看一眼，不各找一遍 */
function parentRule(doc: AnimationDoc, layer: string, inside: string | null): (target: Layer) => boolean {
  const below = new Set(descendants(doc, layer));
  const within = inside ? new Set(descendants(doc, inside)) : null;
  const bone = doc.layers.some((l) => l.id === layer && l.type === 'bone');
  return (target) => {
    if (target.id === layer || target.type === 'adjust' || target.type === 'bone') return false;
    // 骨骼只能挂在模型上
    if (target.type !== 'model' && bone) return false;
    if (below.has(target.id)) return false;
    return !within || target.id === inside || within.has(target.id);
  };
}

export function canParent(doc: AnimationDoc | undefined, layer: string, parent: string, inside: string | null): boolean {
  const target = doc?.layers.find((l) => l.id === parent);
  return !!doc && !!target && parentRule(doc, layer, inside)(target);
}

/** 能当这个图层父级的全部图层，按文档里的次序 */
export const parentOptions = (doc: AnimationDoc, layer: string, inside: string | null): Layer[] => doc.layers.filter(parentRule(doc, layer, inside));
