import { compositionPath } from '../../../shared/animation/composition-time';
import type { MotionRole } from '../../../shared/animation/motion-clips';
import { motionClipEnd } from '../../../shared/animation/motion-math';
import { docDuration } from '../../../shared/animation/resolve';
import { isParamRef, MAX_ANIMATION_DURATION, type AnimationDoc, type Layer, type MotionClip } from '../../../shared/animation/schema';

type Extension = { duration: number } | { reason: 'limit' | 'bound' | 'nested' | 'trimmed' } | null;

/** 只延长没有绑定的主时间轴。不能靠修改整片时长解决组内时钟、重映射或图层自身的出点。 */
export function motionExtension(doc: AnimationDoc, role: MotionRole, clip: MotionClip, inside: string | null, fps: number): Extension {
  const group = inside ? doc.layers.find((l) => l.id === inside) : null;
  let duration = (group?.type === 'group' ? group.length : undefined) ?? docDuration(doc);
  const path = role.parent ? compositionPath(doc, role.parent) : [];
  // 检查器里的片段已经平移到当前时间轴。遇到重映射，后续时刻按该组的内部时间算。
  let offset = 0;
  for (const parent of path.slice(path.findIndex((p) => p.id === inside) + 1)) {
    if (parent.remap) {
      offset = 0;
      duration = parent.length ?? docDuration(doc);
    } else {
      offset += parent.offset ?? 0;
      if (parent.length !== undefined) duration = Math.min(duration, offset + parent.length);
    }
  }
  const end = motionClipEnd(clip);
  if (doc.cover || end <= duration + 1e-9) return null;
  if (end > MAX_ANIMATION_DURATION + 1e-9) return { reason: 'limit' };
  if (inside || path.length) return { reason: 'nested' };
  if (isParamRef(doc.duration)) return { reason: 'bound' };
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  for (let l: Layer | undefined = role; l; l = l.parent ? layers.get(l.parent) : undefined) {
    if (l.to !== undefined && l.to < end - 1e-9) return { reason: 'trimmed' };
  }
  // 重复和变速会产生非整数帧。向上取整，避免最后一个子帧被截掉。
  return { duration: Math.min(MAX_ANIMATION_DURATION, Math.ceil((end - 1e-9) * fps) / fps) };
}
