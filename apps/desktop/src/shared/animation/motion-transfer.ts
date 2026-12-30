// 跨工程编排包：只按当前工程里用户明确选中的角色、物品挂点和目标绑定，不按同名猜测。
import { MotionBindingsSchema, MotionPackSchema, PACK_AIMS, type MotionBindings, type MotionPack } from '../motion-pack';
import { round, type EaseEval } from './edit';
import { appendMotionClip, motionFits, takesMotions, type MotionResult, type MotionRole } from './motion-clips';
import { HANDS, hasGaze, rigOf, socketsOf } from './roles';
import { CLIP_ROOT_PROPS, MAX_ANIMATION_DURATION, MAX_MOTION_CLIPS, type AnimationDoc, type Layer } from './schema';

export function makeMotionPack(doc: AnimationDoc, layerId: string): MotionPack | null {
  const role = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(role) || !role.motionClips?.length) return null;
  const start = Math.min(...role.motionClips.map((o) => o.at));
  const clips = role.motionClips.map((o) => ({ ...o, at: round(o.at - start, 6) }));
  const items = Object.fromEntries(HANDS.flatMap((hand) => {
    const held = role.items?.[hand];
    return held ? [[hand, typeof held === 'string' ? held : held.id]] : [];
  }));
  const aims = Object.fromEntries(PACK_AIMS.flatMap((key) => {
    const id = key === 'gaze' ? role.gaze?.target : role.ik?.[key]?.target;
    const target = doc.layers.find((l) => l.id === id);
    return target ? [[key, target.name]] : [];
  }));
  const mounts = doc.layers.flatMap((l) => {
    if (l.parent !== role.id || !l.attach || (l.type !== 'item' && l.type !== 'model')) return [];
    const offset = Object.fromEntries(CLIP_ROOT_PROPS.flatMap((p) => typeof l.props[p] === 'number' ? [[p, l.props[p]]] : []));
    return [{ part: l.attach, name: l.name, offset }];
  });
  const parsed = MotionPackSchema.safeParse({
    kind: 'allay-motion-pack', formatVersion: 1, name: role.name, clips,
    ...(Object.keys(items).length && { items }), ...(Object.keys(aims).length && { aims }), ...(mounts.length && { mounts }),
  });
  return parsed.success ? parsed.data : null;
}

/** 只有同合成内的普通图层能当目标。挂件只允许选没有路径、链接和动画变换的物品或模型。 */
export function packTargets(doc: AnimationDoc, layerId: string, mount: boolean): Layer[] {
  const ancestors = new Set([layerId]);
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const container = (id: string) => {
    for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) {
      const parent = byId.get(p);
      if (parent?.type === 'group' && parent.composite) return p;
    }
    return null;
  };
  const composition = container(layerId);
  for (let p = byId.get(layerId)?.parent; p && !ancestors.has(p); p = byId.get(p)?.parent) ancestors.add(p);
  return doc.layers.filter((l) => {
    if (l.id === layerId || l.type === 'adjust' || l.type === 'bone' || l.type === 'cell' || container(l.id) !== composition) return false;
    if (!mount) return true;
    return !ancestors.has(l.id) && !l.locked && !l.path && (l.type === 'item' || l.type === 'model') && CLIP_ROOT_PROPS.every((p) => !l.links?.[p] && (l.props[p] === undefined || typeof l.props[p] === 'number'));
  });
}

export function fitsMotionPack(role: MotionRole, pack: MotionPack): boolean {
  return !role.locked && pack.clips.every((o) => motionFits(role, o));
}

/** 先检查所有目标再提交。取消或重绑失败不留下半个动作包。 */
export function applyMotionPack(doc: AnimationDoc, layerId: string, input: MotionPack, at: number, bindings: MotionBindings, solve: EaseEval): MotionResult {
  const parsed = MotionPackSchema.safeParse(input);
  const chosen = MotionBindingsSchema.safeParse(bindings);
  if (!parsed.success || !chosen.success) return { error: 'binding' };
  const pack = parsed.data;
  const choices = chosen.data;
  const source = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(source)) return { error: 'layer' };
  if (source.locked) return { error: 'locked' };
  if (!fitsMotionPack(source, pack)) return { error: 'target' };
  if ((source.motionClips?.length ?? 0) + pack.clips.length > MAX_MOTION_CLIPS) return { error: 'full' };
  if (!(at >= 0) || pack.clips.some((o) => at + o.at > MAX_ANIMATION_DURATION)) return { error: 'range' };
  const role = structuredClone(source);
  if (choices.items && pack.items) role.items = { ...role.items, ...pack.items };
  const goals = new Set(packTargets(doc, layerId, false).map((l) => l.id));
  for (const key of PACK_AIMS) {
    const target = choices.aims?.[key];
    if (!target) continue;
    if (!pack.aims?.[key] || !goals.has(target)) return { error: 'binding' };
    if (key === 'gaze') {
      if (!hasGaze(role)) return { error: 'binding' };
      role.gaze = { limit: 75, body: 0.2, delay: 0.15, ...role.gaze, target };
    } else {
      if (role.type === 'entity' && !rigOf(role).reach) return { error: 'binding' };
      role.ik = { ...role.ik, [key]: { target } };
    }
  }
  const options = packTargets(doc, layerId, true);
  const mounts = new Map<string, Layer>();
  for (const [i, id] of (choices.mounts ?? []).entries()) {
    if (!id) continue;
    const hint = pack.mounts?.[i];
    const part = options.find((l) => l.id === id);
    if (!hint || !part || !socketsOf(role).includes(hint.part) || mounts.has(id)) return { error: 'binding' };
    const child = structuredClone(part);
    child.parent = role.id;
    child.attach = hint.part;
    for (const p of CLIP_ROOT_PROPS) {
      const value = hint.offset[p];
      if (value === undefined) delete child.props[p];
      else child.props[p] = value;
    }
    mounts.set(id, child);
  }
  let result: MotionResult = { doc: { ...doc, layers: doc.layers.map((l) => l.id === role.id ? role : mounts.get(l.id) ?? l) }, id: role.id };
  for (const clip of pack.clips) {
    result = appendMotionClip(result.doc, layerId, { ...clip, at: at + clip.at }, solve);
    if ('error' in result) return result;
  }
  return result;
}
