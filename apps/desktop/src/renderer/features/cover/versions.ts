import type { OutputSettings } from '@allay/template-sdk';
import i18next from 'i18next';
import { z } from 'zod';
import { reframeCover } from '../../../shared/animation/cover-reframe';
import { activeCoverDoc } from '../../../shared/animation/cover-versions';
import { AnimationDocSchema, compositionLimit, compositionPeak, MAX_ANIMATION_CHARS, MAX_COVER_VERSIONS, serializeAnimation, type AnimationDoc } from '../../../shared/animation/schema';
import { shareWith } from '../../../shared/animation/share';
import { COVER_PRESETS } from '../../../shared/cover';
import { userBusy } from '../../app/localEditor';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { sourceFromDoc } from '../animation/source';
import { selectCover } from './selection';

const revision = z.int().nonnegative();
const name = z.string().trim().min(1).max(40);
const id = z.string().regex(/^v[1-9]\d{0,7}$/);
export const CoverEditSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), revision, name, size: z.enum(['original', ...COVER_PRESETS.map((s) => s.key)]) }),
  z.strictObject({ op: z.literal('switch'), revision, id }),
  z.strictObject({ op: z.literal('remove'), revision, id }),
  z.strictObject({ op: z.literal('rename'), revision, name }),
]);
type VersionChange = z.infer<typeof CoverEditSchema>;
type Failure = 'busy' | 'tooLarge' | 'limit' | 'duplicate' | 'invalid' | 'capacity';
export const CoverEditResult = z.enum(['ok', 'busy', 'tooLarge', 'limit', 'duplicate', 'invalid', 'capacity']);

function nextLabel(used: string[]) {
  return Array.from('ABCDEFGHIJ').find((label) => !used.includes(label)) ?? 'A';
}

export function currentLabel(doc: AnimationDoc): string {
  return doc.cover?.label ?? nextLabel((doc.cover?.versions ?? []).map((v) => v.name));
}

export function suggestedLabel(doc: AnimationDoc): string {
  return nextLabel([currentLabel(doc), ...(doc.cover?.versions ?? []).map((v) => v.name)]);
}

interface CoverState { doc: AnimationDoc; output: OutputSettings }

/** 切换时将正在编辑的文档连同画布送回空出的槽位，保留所有未另存的改动。 */
export function changeVersion({ doc, output }: CoverState, action: VersionChange): CoverState | Failure {
  if (!doc.cover) return 'invalid';
  const versions = doc.cover.versions ?? [];
  const current = currentLabel(doc);
  if ('name' in action && (versions.some((v) => v.name === action.name) || (action.op === 'create' && current === action.name))) return 'duplicate';
  if (action.op === 'create' && versions.length >= MAX_COVER_VERSIONS) return 'limit';
  const dimension = (s: OutputSettings) => ({ width: s.width, height: s.height, fps: s.fps });
  const backup = { name: current, ...dimension(output), doc: activeCoverDoc(doc) };
  let raw: unknown;
  let canvas = output;
  if (action.op === 'create') {
    const preset = COVER_PRESETS.find((p) => p.key === action.size);
    if (preset) canvas = { width: preset.width, height: preset.height, fps: output.fps };
    let n = 1;
    while (versions.some((v) => v.id === 'v' + n)) n++;
    const copy = reframeCover(doc, output, canvas);
    raw = { ...copy, cover: { ...copy.cover, label: action.name, versions: [...versions, { id: 'v' + n, ...backup }] } };
  } else if (action.op === 'rename') {
    raw = { ...doc, cover: { ...doc.cover, label: action.name } };
  } else {
    const saved = versions.find((v) => v.id === action.id);
    if (!saved) return 'invalid';
    if (action.op === 'remove') {
      raw = { ...doc, cover: { ...doc.cover, versions: versions.filter((v) => v !== saved) } };
    } else {
      canvas = dimension(saved);
      raw = { ...saved.doc, cover: { ...saved.doc.cover, label: saved.name, versions: versions.map((v) => v === saved ? { id: v.id, ...backup } : v) } };
    }
  }
  if (JSON.stringify(raw).length > MAX_ANIMATION_CHARS) return 'tooLarge';
  const checked = AnimationDocSchema.safeParse(raw);
  if (!checked.success) return 'invalid';
  const peak = compositionPeak(checked.data.layers);
  if (peak > compositionLimit(canvas) && (peak > compositionPeak(doc.layers) || canvas.width * canvas.height > output.width * output.height)) return 'capacity';
  return { doc: shareWith(doc, checked.data), output: canvas };
}

/** 切换并非编写脚本，不能走自动信任新脚本的文本编辑路径。由 watchScripts 重新核对授权。 */
export function editCoverVersion(action: VersionChange): z.infer<typeof CoverEditResult> {
  const state = useProjectStore.getState();
  const source = state.template;
  if (action.revision !== state.revision || !source?.animation?.doc.cover || source.animation.issues.length || userBusy()) return 'busy';
  try {
    const next = changeVersion({ doc: source.animation.doc, output: state.output }, action);
    if (typeof next === 'string') return next;
    const text = serializeAnimation(next.doc);
    if (text.length > MAX_ANIMATION_CHARS) return 'tooLarge';
    if (text === source.animation.text && next.output === state.output) return 'ok';
    const template = { ...source, ...sourceFromDoc(source.ref, next.doc, text, [], source.animation.origin), assets: source.assets };
    beginGesture();
    try {
      if (template.code === source.code && JSON.stringify(template.manifest) === JSON.stringify(source.manifest)) state.setAnimationSource(template);
      else state.setTemplate(template, state.params, i18next.language);
      state.setOutput(next.output);
    } finally { endGesture(); }
    if (action.op === 'switch' || action.op === 'create') selectCover(next.doc, 0);
    return 'ok';
  } catch {
    return 'invalid';
  }
}
