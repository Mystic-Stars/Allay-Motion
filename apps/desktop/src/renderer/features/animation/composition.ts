// 预览和导出始终使用主时间轴。编辑时沿当前打开的合成路径换算，只有定位才反查主时间轴。
import { compositionPath, insideClock, outerForInside, toOuterTime } from '../../../shared/animation/composition-time';
import { descendants } from '../../../shared/animation/layers';
import { docDuration, resolveDoc } from '../../../shared/animation/resolve';
import { ANIM_PROPS, type AnimationDoc } from '../../../shared/animation/schema';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { easeEval } from './easeEval';
import { useAnimationUi } from './uiState';

export function useEditDoc() {
  const inside = useAnimationUi((s) => s.inside);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  return doc ? toOuterTime(doc, inside) : null;
}

export function editDuration(doc: AnimationDoc, inside = useAnimationUi.getState().inside): number {
  const group = inside && doc.layers.find((l) => l.id === inside);
  return (group && group.type === 'group' ? group.length : undefined) ?? docDuration(doc);
}

/** 只给时间轴、曲线与吸附用，绝不回写这份裁过的文档。 */
export function timelineDoc(doc: AnimationDoc, inside: string | null) {
  const resolved = resolveDoc(doc);
  for (const l of resolved.layers) if (l.links) for (const p of ANIM_PROPS) if (l.links[p]) delete l.props[p];
  if (inside) {
    const ids = new Set(descendants(doc, inside));
    resolved.layers = resolved.layers.filter((l) => ids.has(l.id));
    resolved.duration = editDuration(doc, inside);
    resolved.sounds = [];
    resolved.markers = [];
    resolved.cutTime = null;
    delete resolved.workArea;
  }
  return resolved;
}

function local(doc: AnimationDoc | undefined, inside: string | null, t: number): number {
  if (!doc || !inside) return t;
  const value = insideClock(compositionPath(doc, inside), t, easeEval);
  return Math.min(editDuration(doc, inside), Math.max(0, value));
}

export function useEditTime(): number {
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const inside = useAnimationUi((s) => s.inside);
  const time = useTransportStore((s) => s.time);
  return local(doc, inside, time);
}

export function editTime(): number {
  return local(useProjectStore.getState().template?.animation?.doc, useAnimationUi.getState().inside, useTransportStore.getState().time);
}

export function seekEditTime(t: number): void {
  const { template, output } = useProjectStore.getState();
  const doc = template?.animation?.doc;
  const inside = useAnimationUi.getState().inside;
  const tr = useTransportStore.getState();
  if (!doc || !inside) return tr.setTime(t);
  const target = Math.min(editDuration(doc, inside), Math.max(0, t));
  tr.setTime(outerForInside(compositionPath(doc, inside), target, docDuration(doc), output.fps, easeEval, tr.time));
}
