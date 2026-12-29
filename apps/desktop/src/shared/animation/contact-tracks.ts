// 自动接触仍写在普通轨道上。重算时拿上一次写出的值和当前文档对比，保留手动挪过、删过或另加的键。
import { KEY_EPSILON, round } from './edit';
import { groundIndices } from './ground';
import { CONTACT_PROPS, isKeyed, isParamRef, MAX_KEYS, type AnimationDoc, type ContactBake, type Keyframe, type Layer, type Track } from './schema';

export type ContactRole = Extract<Layer, { type: 'player' | 'entity' }>;
export type ContactRange = { from: number; to: number };
type Span = ContactBake['spans'][number];
type Signature = [number, string];

/** 普通变更检测摘要，顺序不受 JSON 对象各字段书写先后的影响。 */
export function contactHash(value: unknown): string {
  const text = JSON.stringify(value, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0');
}

/** 只看会改变脚步的输入。音量、标记、装备和手部调整不触发重算。 */
export function contactInput(doc: AnimationDoc, id: string): string {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const role = byId.get(id);
  if (role?.type !== 'player' && role?.type !== 'entity') return '';
  const contributing = new Set([id, ...groundIndices(doc, id).map((i) => doc.layers[i]!.id)]);
  const sources = [];
  for (const key of contributing) {
    const l = byId.get(key);
    if (!l) continue;
    if (l.parent) contributing.add(l.parent);
    const props = Object.fromEntries(Object.entries(l.props).filter(([p]) => /^(?:[xyz]|rot[XYZ]|scale[XYZ]?|stretch|progress|facing|stride|(?:right|left)(?:Knee|Leg[XYZ])|overlay\d+)$/.test(p)));
    if (l.id === id && role.contacts?.baseY !== undefined) props.y = role.contacts.baseY;
    sources.push([l.id, l.parent, l.from, l.to, l.hidden, props, l.path, l.links,
      l.type === 'block' ? [l.block, l.state, l.size, l.shatter] : l.type === 'structure' ? [l.structure, l.size, l.shatter]
        : l.type === 'group' ? [l.length, l.offset, l.remap] : null]);
  }
  const parameters = doc.params.flatMap((p) => ['duration', 'number', 'block', 'structure'].includes(p.type) ? [[p.key, p.default]] : []);
  return contactHash([doc.duration, parameters, sources, role.type === 'entity' && [role.entity, role.baby], role.size, role.speed, role.action, role.face, role.motionClips, role.overlays]);
}

export function staleContacts(doc: AnimationDoc, id: string): Span[] {
  const role = doc.layers.find((l) => l.id === id);
  if ((role?.type !== 'player' && role?.type !== 'entity') || !role.contacts?.spans.length) return [];
  const current = contactInput(doc, id);
  return role.contacts.spans.filter((s) => s.input !== current);
}

/** 分段更新。只重算了一段时，前后尚未重新计算的区间仍显示过期。 */
export function rememberSpan(bake: ContactBake, kind: Span['kind'], { from, to }: ContactRange, input: string): boolean {
  const parts: Span[] = [];
  for (const s of bake.spans) {
    if (s.kind !== kind || s.to <= from || s.from >= to) parts.push(s);
    else {
      if (s.from < from) parts.push({ ...s, to: from });
      if (s.to > to) parts.push({ ...s, from: to });
    }
  }
  parts.push({ kind, from, to, input });
  parts.sort((a, b) => a.kind === b.kind ? a.from - b.from : a.kind < b.kind ? -1 : 1);
  bake.spans = [];
  for (const span of parts) {
    const last = bake.spans.at(-1);
    if (last && last.kind === span.kind && last.input === span.input && last.to === span.from) last.to = span.to;
    else bake.spans.push(span);
  }
  return bake.spans.length <= 128;
}

const keyHash = (k: Keyframe) => contactHash([k.v, k.ease ?? 'linear']);
const snapshot = (track: Track | undefined): Signature[] =>
  isKeyed(track) ? track.keys.map((k) => [round(k.t), keyHash(k)]) : track === undefined ? [] : [[-1, contactHash(track)]];

export const boundContactTrack = (track: Track | undefined) =>
  isParamRef(track) || (isKeyed(track) && (track.loop !== undefined || track.keys.some((k) => isParamRef(k.v))));

/** 保留用户修改。先以解算出的轨道为底稿，再恢复区间外的原键和手调的键。被删掉、挪走的键不在旧时刻重新出现。 */
export function rememberContactTracks(doc: AnimationDoc, before: ContactRole, role: ContactRole, range: ContactRange, keep: boolean): boolean {
  const bake = role.contacts ??= { spans: [], tracks: {} };
  const inside = (t: number) => t >= range.from - 1e-6 && t <= range.to + 1e-6;
  for (const p of CONTACT_PROPS) {
    const old = before.props[p];
    const next = role.props[p];
    const past = before.contacts?.tracks[p];
    if (p === 'y' && !past && contactHash([old]) === contactHash([next])) continue;
    if (p === 'y' && bake.baseY === undefined) bake.baseY = structuredClone(old ?? 0) as NonNullable<ContactBake['baseY']>;
    const previous = new Map(past);
    const fresh = snapshot(next);
    const automatic = new Map(fresh);
    const existed = new Map(snapshot(old));
    const manual = (time: number) => keep && (previous.get(time) !== existed.get(time)) && (p !== 'y' || !!past);
    if (keep && !isKeyed(old) && ((old !== undefined && manual(-1)) || (old === undefined && past?.length))) {
      if (old === undefined) delete role.props[p];
      else role.props[p] = structuredClone(old);
      continue;
    }
    if (isKeyed(old)) {
      const keepKeys = structuredClone(old.keys.filter((k) => !inside(k.t) || manual(round(k.t))));
      if (keepKeys.length || (past?.length && isKeyed(next))) {
        const generated = isKeyed(next) ? next.keys : typeof next === 'number' ? [
          { t: range.from, v: next }, { t: range.to, v: next },
        ] : [];
        if (typeof next === 'number') {
          automatic.delete(-1);
          for (const k of generated) automatic.set(round(k.t), keyHash(k));
        }
        const keys = [...keepKeys, ...generated.filter((k) => {
          const t = round(k.t);
          if (keepKeys.some((other) => Math.abs(other.t - t) < KEY_EPSILON)) return false;
          if (keep && previous.has(t) && !existed.has(t)) return false;
          return inside(k.t) || (!past && !existed.has(t));
        })].sort((a, b) => a.t - b.t);
        if (keys.length > MAX_KEYS) return false;
        if (keys.length) role.props[p] = { keys };
        else delete role.props[p];
      }
    }
    for (const [time] of automatic) {
      if (time >= 0 && !inside(time) && (past || existed.has(time))) automatic.delete(time);
    }
    for (const [time, hash] of previous) if (time >= 0 && !inside(time)) automatic.set(time, hash);
    if (automatic.size > MAX_KEYS) return false;
    bake.tracks[p] = [...automatic].sort(([a], [b]) => a - b);
  }
  return rememberSpan(bake, 'feet', range, contactInput(doc, role.id));
}
