import type { ContentBounds } from '@allay/template-sdk';
import type { FrameSize } from '../../../shared/animation/cover-framing';
import { resolveDoc } from '../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { corners, layerFrames, stageSize } from '../../../shared/animation/stage-geometry';
import { easeEval } from '../animation/easeEval';

export interface CompositionCheck {
  cropped: string[];
  margin: string[];
  badge: string[];
}

/** 角标只作占位，不假设平台样式。以画面短边为尺，横竖图上的尺寸一致。 */
export function badgeBox(size: FrameSize) {
  const unit = Math.min(size.width, size.height) / 100;
  const width = 37 * unit, height = 17 * unit, inset = 4 * unit;
  return { left: 1 - (width + inset) / size.width, top: 1 - (height + inset) / size.height, width: width / size.width, height: height / size.height };
}

/** 用编辑器同一帧的相机投影与 Worker 量出的文字边界估计，透明描边、脚本、遮罩等仍需看最终图。 */
export function checkComposition(doc: AnimationDoc, size: FrameSize, time: number, bounds: ContentBounds): CompositionCheck | null {
  if (doc.script?.code.trim()) return null;
  const stage = stageSize(size), badge = badgeBox(size);
  const result: CompositionCheck = { cropped: [], margin: [], badge: [] };
  const frames = layerFrames(resolveDoc(doc), time, easeEval, stage.height, true, bounds);
  const solo = frames.some((f) => f.solo);
  for (const frame of frames) {
    const l = doc.layers[frame.index]!;
    if (!frame.visible || !frame.opacity || (solo && !frame.solo) || (l.type !== 'text' && l.type !== 'player')) continue;
    const pts = corners(frame);
    const x = pts.map((p) => 0.5 + p.x / stage.width);
    const y = pts.map((p) => 0.5 - p.y / stage.height);
    const left = Math.min(...x), right = Math.max(...x), top = Math.min(...y), bottom = Math.max(...y);
    if (left < 0 || top < 0 || right > 1 || bottom > 1) result.cropped.push(l.name);
    else if (left < 0.1 || top < 0.1 || right > 0.9 || bottom > 0.9) result.margin.push(l.name);
    if (right > badge.left && bottom > badge.top && left < badge.left + badge.width && top < badge.top + badge.height) result.badge.push(l.name);
  }
  return result;
}
