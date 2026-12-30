// 移动时朝前进方向转身（docs/animation-editor.md 6.21.1）：编辑器这一侧的取值，规则和 Worker 里的 facingOf 相同（T-ANIM-FACE 核对）。
import type { EaseEval } from './edit';
import { propValue } from './edit';
import { facingAt, facingTable, type FacingTable } from './facing-math';
import { motionClipEnd } from './motion-math';
import { pathAt, pathShift, pathTable } from './path';
import { linkedValue } from './property-links';
import type { ResolvedDoc, ResolvedLayer } from './resolve';
import { isKeyed, type AnimProp, type Layer } from './schema';

type Faced = Extract<Layer, { type: 'player' | 'entity' | 'model' }>;
/** 有正面、能自动转身的图层 */
export const canFace = (l: { type: string }): l is Faced => l.type === 'player' || l.type === 'entity' || l.type === 'model';

const tables = new WeakMap<ResolvedLayer, { ease: EaseEval; table: FacingTable; end: number }>();
const MOVES: readonly AnimProp[] = ['x', 'z', 'progress'];

/**
 * t 时刻自动转身转了多少度，加在 rotY 上；没开时是 0。
 * 位置链接着别的图层时要给 doc（没有代入链接值的那一份），不给就按图层自己的轨道算
 */
export function facingYaw(l: ResolvedLayer, t: number, ease: EaseEval, doc?: ResolvedDoc): number {
  if (!('face' in l) || !l.face) return 0;
  let hit = tables.get(l);
  // 循环的位移没有尽头：表不够长就加倍重算
  const need = t + l.face.lead + l.face.smooth;
  if (!hit || hit.ease !== ease || hit.end < need) {
    const linked = doc !== undefined && [...MOVES, 'facing' as const].some((p) => l.links?.[p]);
    const v = (p: AnimProp, at: number) => (linked && l.links?.[p] ? linkedValue(doc, l, p, at, ease) : propValue(l, p, at, ease));
    const lengths = l.path ? pathTable(l.path) : null;
    const place = (at: number): readonly [number, number] => {
      const on = l.path ? pathShift(l.path, pathAt(l.path, lengths!, v('progress', at))) : null;
      return [v('x', at) + (on?.x ?? 0), v('z', at) + (on?.z ?? 0)];
    };
    const keyed = [...MOVES, 'facing' as const].flatMap((p) => { const tr = l.props[p]; return isKeyed(tr as never) ? [tr as { keys: readonly { t: number }[]; loop?: unknown }] : []; });
    const times = keyed.flatMap((tr) => [tr.keys[0]!.t, tr.keys.at(-1)!.t]);
    if ('motionClips' in l) for (const o of l.motionClips ?? []) if (!o.off && (o.tracks.x || o.tracks.z)) times.push(Math.min(doc?.duration ?? 300, motionClipEnd(o)));
    const end = !linked && !keyed.some((tr) => tr.loop) ? Infinity : 0;
    // 最后一键之后还要留出把弯转完的时间
    const to = end ? Math.max(1, ...times) + l.face.smooth + l.face.lead : 2 ** Math.ceil(Math.log2(Math.max(16, need, ...times)));
    hit = { ease, end: end || to, table: facingTable(place, (at) => v('facing', at), 0, to, l.size, l.face.smooth, l.face.lead) };
    tables.set(l, hit);
  }
  return facingAt(hit.table, t, doc && l.links?.facing ? linkedValue(doc, l, 'facing', t, ease) : propValue(l, 'facing', t, ease));
}
