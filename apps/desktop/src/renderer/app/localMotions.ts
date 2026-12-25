// 本地连接用个人动作库（docs/animation-editor.md 6.22.1）：列、存、改名和分类。没有删除：库不在撤销范围里，删了找不回来。
import { clipRange, cutClip } from '../../shared/animation/clips';
import type { AnimationDoc } from '../../shared/animation/schema';
import type { AnimationAction, AnimationResult } from '../../shared/local-animation';
import type { MotionEntry, SaveMotionResult } from '../../shared/motions';
import { easeEval } from '../features/animation/easeEval';
import { loadMotions, saveMotion, updateMotion } from '../features/animation/motionLibrary';

type Args<N extends AnimationAction['name']> = Extract<AnimationAction, { name: N }>['args'];

const itemOf = (m: MotionEntry) => ({ motion: m.id, name: m.name, category: m.category, length: m.length, moves: [...Object.keys(m.tracks), ...Object.keys(m.bones ?? {}).map((b) => `bone ${b}`)].slice(0, 80) });
const invalid = (path: string, message: string): AnimationResult => ({ error: 'invalid', issues: [{ path, message }] });
const answer = (r: SaveMotionResult): AnimationResult => {
  if (r.ok) return itemOf(r.motion);
  if (r.error === 'library-full') return invalid('name', 'the motion library is full; ask the user to delete some motions');
  return { error: r.error === 'too-large' ? 'tooLarge' : 'failed' };
};

export async function listMotions({ query = '', category }: Args<'list_motions'>): Promise<AnimationResult> {
  const words = query.trim().toLowerCase();
  const found = (await loadMotions()).filter((m) => (category === undefined || m.category === category) && `${m.name} ${m.category}`.toLowerCase().includes(words));
  return { motions: found.map(itemOf) };
}

export async function keepMotion(doc: AnimationDoc, { layer, name, category = '', from, to }: Args<'save_motion'>): Promise<AnimationResult> {
  if (!doc.layers.some((l) => l.id === layer)) return invalid('layer', 'unknown layer');
  const range = clipRange(doc, layer);
  const cut = cutClip(doc, layer, { from: from ?? range?.from ?? 0, to: to ?? range?.to ?? 0 }, easeEval);
  if ('error' in cut) return invalid('layer', cut.error === 'layer' ? 'only player, entity and model layers have motions' : 'there are no keyframes to store in this range');
  return answer(await saveMotion({ name, category, ...cut }));
}

export async function changeMotion({ motion, ...patch }: Args<'update_motion'>): Promise<AnimationResult> {
  const r = await updateMotion(motion, patch);
  return r ? answer(r) : invalid('motion', 'is not in the motion library; see list_motions');
}
