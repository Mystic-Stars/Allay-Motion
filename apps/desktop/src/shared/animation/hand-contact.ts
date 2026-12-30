// 拿起和放下用两次已有的无跳变挂接。只处理还没独立运动的道具，避免截断或冻结已有的关键帧。
import { z } from 'zod';
import { attachLayer, type AttachError } from './attach';
import { compositionPath } from './composition-time';
import { contactHash } from './contact-tracks';
import { round, type EaseEval } from './edit';
import { hasLimbs } from './limbs';
import { docDuration } from './resolve';
import { isKeyed, isParamRef, LAYER_ID_RE, MAX_ANIMATION_DURATION, MAX_ANIMATION_MARKERS, type AnimationDoc, type Layer } from './schema';
import type { MeasuredBounds, SocketMatrix } from './stage-geometry';

export const HandRequestSchema = z.strictObject({
  layer: z.string().regex(LAYER_ID_RE), prop: z.string().regex(LAYER_ID_RE),
  limb: z.enum(['leftHand', 'rightHand']),
  from: z.number().min(0).max(MAX_ANIMATION_DURATION), to: z.number().min(0).max(MAX_ANIMATION_DURATION),
  markers: z.boolean().default(true),
}).refine((r) => r.to > r.from);
export type HandRequest = z.infer<typeof HandRequestSchema>;
type ErrorCode = AttachError | 'unsupported' | 'remap' | 'markerLimit';

const transform = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'stretch'] as const;
export function carryProps(doc: AnimationDoc, actor: string): Layer[] {
  const role = doc.layers.find((l) => l.id === actor);
  if (!role || !hasLimbs(role)) return [];
  const parents = new Set(doc.layers.map((l) => l.parent));
  return doc.layers.filter((l) =>
    (l.type === 'block' || (l.type === 'item' && !l.mode)) && !l.hidden && !l.locked && !l.attach && !l.path &&
    !l.repeat && !l.shatter && l.parent === role.parent && !parents.has(l.id) &&
    transform.every((p) => !l.links?.[p] && !isKeyed(l.props[p]) && !isParamRef(l.props[p])));
}

export function carryProp(
  source: AnimationDoc, request: HandRequest, solve: EaseEval, pickup: SocketMatrix | null, release: SocketMatrix | null,
  names: { held: string; released: string; grab: string; drop: string },
  measured?: { pickup: MeasuredBounds; release: MeasuredBounds },
): { doc: AnimationDoc; held: string; released: string | null } | { error: ErrorCode } {
  const { layer, prop, limb, from, to } = request;
  const role = source.layers.find((l) => l.id === layer);
  if ((role?.type !== 'player' && role?.type !== 'entity') || !hasLimbs(role)) return { error: 'layer' };
  if (role.locked) return { error: 'locked' };
  const item = carryProps(source, layer).find((l) => l.id === prop);
  if (!item || role.repeat || role.ik?.[limb]?.target === prop) return { error: 'unsupported' };
  const path = compositionPath(source, layer);
  if (path.some((g) => g.remap)) return { error: 'remap' };
  const duration = path.at(-1)?.length ?? docDuration(source);
  if (from < Math.max(item.from ?? 0, role.from ?? 0) || to > Math.min(item.to ?? duration, role.to ?? duration, duration)) return { error: 'interval' };
  const attached = attachLayer(source, prop, {
    to: layer, part: limb, t: from, socket: pickup, measured: measured?.pickup,
    ...(from > (item.from ?? 0) && { split: { suffix: names.held, duration } }),
  }, solve);
  if ('error' in attached) return attached;
  let doc = attached.doc;
  let released: string | null = null;
  if (to < (item.to ?? duration)) {
    if (!release) return { error: 'unready' };
    const detached = attachLayer(doc, attached.id, {
      to: null, t: to, split: { suffix: names.released, duration },
      measured: { ...measured?.release, [attached.id]: { socket: release } },
    }, solve);
    if ('error' in detached) return detached;
    doc = detached.doc;
    released = detached.id;
  }
  if (request.markers) {
    const markers = doc.markers ??= [];
    const offset = path.reduce((n, g) => n + (g.offset ?? 0), 0);
    if (markers.length + 2 > MAX_ANIMATION_MARKERS) return { error: 'markerLimit' };
    for (const [t, label, tagColor] of [[from, names.grab, 'green'], [to, names.drop, 'amber']] as const) {
      const at = round(t + offset);
      if (at < 0 || at > docDuration(source)) return { error: 'interval' };
      const base = 'grip-' + contactHash([layer, prop, limb, t]);
      let id = base;
      for (let i = 2; markers.some((m) => m.id === id); i++) id = `${base}-${i}`;
      markers.push({ id, t: at, label: label.slice(0, 60), tagColor });
    }
  }
  return { doc, held: attached.id, released };
}
