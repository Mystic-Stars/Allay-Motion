// 写入复用动作面板已有的两个入口。预览不动文档，确认时把时长、步态与动作一次交给 replaceDoc。
import { placeClip } from '../../../../shared/animation/clips';
import { round, type EaseEval } from '../../../../shared/animation/edit';
import { insertMotionClip, takesMotions } from '../../../../shared/animation/motion-clips';
import { isHumanoid, rigOf } from '../../../../shared/animation/roles';
import { MAX_ANIMATION_DURATION, type AnimationDoc, type Layer } from '../../../../shared/animation/schema';
import type { CapturePreview } from './protocol';

export const supportsCapture = (layer: Layer) => layer.type === 'player' || (layer.type === 'entity' && isHumanoid(layer.entity) && !!rigOf(layer).limbs);
export interface CapturePlacement {
  layer: string;
  at: number;
  duration: number;
  extend: boolean;
  still: boolean;
  mode: 'keys' | 'instance';
  name: string;
}

/** 时刻以万分之一秒写入，图层入点可能仍是未舍入的帧时间，例如 1/30。 */
export function captureWindow(layer: Pick<Layer, 'from' | 'to'>, at: number, length: number, duration: number) {
  const until = Math.min(duration, layer.to ?? MAX_ANIMATION_DURATION);
  const end = round(at + length);
  const before = !Number.isFinite(at) || at < 0 || at < (layer.from ?? 0) - 0.0001;
  const exceeds = end > until + 0.0001;
  const withinLayer = end <= (layer.to ?? MAX_ANIMATION_DURATION) + 0.0001 && end <= MAX_ANIMATION_DURATION;
  return { until, end, before, exceeds, withinLayer };
}

export function placeCapture(doc: AnimationDoc, clip: CapturePreview, options: CapturePlacement, solve: EaseEval) {
  const { at, layer, mode, duration, name } = options;
  const target = doc.layers.find((l) => l.id === layer);
  if (!takesMotions(target) || !supportsCapture(target)) return { error: 'target' } as const;
  if (target.locked) return { error: 'locked' } as const;
  const { before, end, exceeds, withinLayer } = captureWindow(target, at, clip.length, duration);
  if (before || !withinLayer || (exceeds && (!options.extend || typeof doc.duration !== 'number' || duration !== doc.duration))) return { error: 'range' } as const;
  const source = exceeds ? { ...doc, duration: end } : doc;
  const settings = { at, name, fadeIn: 0, fadeOut: 0 };
  const result = mode === 'keys'
    ? placeClip(source, layer, clip, settings, solve)
    : insertMotionClip(source, layer, clip, settings, solve);
  if ('error' in result) return result;
  const changed = result.doc.layers.find((l) => l.id === layer);
  if (!takesMotions(changed)) return { error: 'target' } as const;
  if (mode === 'keys' && JSON.stringify(changed.props) === JSON.stringify(target.props)) return { error: 'unchanged' } as const;
  if (options.still) changed.action = 'still';
  return result;
}
