// 洋葱皮（docs/animation-editor.md 6.25.1）：编辑时在选中的角色旁边画出前后几个关键姿势的半透明残影。
// 只改交给预览的那份文档：多放几个同样的角色图层，各带一个 ghost 字段。工程、导出、给外部取的画面都没有它们。
import { loopKeyTimes, type ResolvedTrack } from './edit';
import { docDuration, resolveShared } from './resolve';
import { isIk, isRoleProp } from './roles';
import { compositionPeak, MAX_ANIMATION_DURATION, type AnimationDoc, type AnimProp, type Layer } from './schema';
import { sceneOf } from './scene3d';

export interface OnionOptions {
  /** 往前、往后各几个姿势（0–4） */
  before: number;
  after: number;
}
export const MAX_GHOSTS = 4;
/** 画布同一刻最多几份整幅合成：不在三维场景里的残影一个占一份 */
export interface OnionRoom {
  limit: number;
}
/** 两个姿势至少隔这么久：走路这类动作每个关节的键错开一点，挤在一起的算一个姿势 */
const APART = 0.12;
const PLACE = new Set<string>(['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'progress']);

/** 一个角色的关键姿势在哪些时刻：同一刻打了键的属性越多越像一个姿势，先挑它们，再填进隔得够远的其余时刻 */
export function poseTimes(doc: AnimationDoc, id: string): number[] {
  const layer = resolveShared(doc).layers.find((l) => l.id === id);
  if (!layer) return [];
  const until = Math.min(MAX_ANIMATION_DURATION, docDuration(doc));
  const count = new Map<number, number>();
  const add = (t: number) => count.set(t, (count.get(t) ?? 0) + 1);
  for (const [prop, track] of Object.entries(layer.props) as [AnimProp, ResolvedTrack | undefined][]) {
    if (typeof track !== 'object' || layer.links?.[prop] || !(PLACE.has(prop) || (isRoleProp(prop) && !isIk(prop)))) continue;
    for (const k of track.keys) add(k.t);
    for (const t of loopKeyTimes(track, 0, until, 2000) ?? []) add(t);
  }
  const picked: number[] = [];
  for (const [t] of [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])) if (picked.every((p) => Math.abs(p - t) >= APART)) picked.push(t);
  return picked.sort((a, b) => a - b);
}

/** 能画残影的图层：角色和生物 */
export const canGhost = (l: Layer | undefined): boolean => l?.type === 'player' || l?.type === 'entity';

/**
 * 预览用的文档：残影紧挨着放在本尊下面，离得越远越淡。运行时按 ghost 取那个姿势的时刻，父级照现在的位置。
 * 没有可画的（没选角色、没有关键帧、合成份数不够）时原样返回
 */
export function withOnion(doc: AnimationDoc, id: string | null, { before, after }: OnionOptions, { limit }: OnionRoom): AnimationDoc {
  const at = doc.layers.findIndex((l) => l.id === id);
  const layer = doc.layers[at];
  if (!layer || !canGhost(layer) || layer.hidden) return doc;
  const times = poseTimes(doc, layer.id);
  if (times.length < 2) return doc;
  let steps = [...Array.from({ length: before }, (_, i) => -1 - i), ...Array.from({ length: after }, (_, i) => i + 1)].sort((a, b) => Math.abs(b) - Math.abs(a));
  // 场景外的残影各占一份整幅合成，放不下时先去掉远的
  if (sceneOf(doc, layer.id) === null) steps = steps.slice(Math.max(0, steps.length - Math.max(0, limit - compositionPeak(doc.layers))));
  if (steps.length === 0) return doc;
  const { matte: _matte, blend: _blend, ...plain } = layer as Extract<Layer, { type: 'player' }>;
  const ghosts = steps.map((step, i) => ({ ...plain, id: `${GHOST}${i}`, locked: true, ghost: { times, step, opacity: 0.4 / Math.abs(step) } }));
  const layers: unknown[] = [...doc.layers];
  layers.splice(at, 0, ...ghosts);
  return { ...doc, layers } as AnimationDoc;
}
/** 图层 id 不能有下划线，所以不会和用户的重名 */
const GHOST = 'ghost_';
