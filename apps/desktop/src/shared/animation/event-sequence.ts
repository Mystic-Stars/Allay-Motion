// 事件编排的事务：只替换自己原样生成的内容。重新生成对不上时仍允许用原参数另建一组。
import { eventCaption, eventCues, eventEnd } from './event-cues';
import { EventGroupId, EventInputSchema, type EventInput, type EventSequence } from './event-plan';
import { eventLayers, type EventActor } from './event-scene';
import type { Marker } from './markers';
import { docDuration } from './resolve';
import {
  AnimationDocSchema, AnimSoundSchema, compositionCapacity, compositionLimit, compositionPeak, isParamRef, MAX_ANIMATION_DURATION, MAX_LAYERS, MAX_SOUNDS, newAnimationDoc,
  type AnimationDoc, type AnimSound, type Layer,
} from './schema';

export type EventGroup = Extract<Layer, { type: 'group' }> & { eventSequence: EventSequence };
export const eventGroup = (l: Layer): l is EventGroup => l.type === 'group' && !!l.eventSequence;
export const EVENT_ERRORS = ['invalid', 'missing', 'edited', 'length', 'bound', 'layers', 'sounds', 'markers', 'capacity', 'changed', 'commit'] as const;
export type EventError = (typeof EVENT_ERRORS)[number];
export type EventName = (key: string, lang: EventSequence['language']) => string;
type Canvas = { width: number; height: number };

interface Parts {
  layers: Layer[];
  markers: Marker[];
  sounds: AnimSound[];
}

function actor(doc: AnimationDoc, source: EventInput['lead']): EventActor | undefined {
  if ('source' in source) return { skin: source };
  const layer = doc.layers.find((l) => l.id === source.layer);
  if (layer?.type !== 'player') return;
  const { skin, armor, expression, cape, textures } = layer;
  return { skin, ...(armor && { armor }), ...(expression && { expression }), ...(cape && { cape }), ...(textures && { textures }) };
}

function parts(id: string, settings: EventSequence, lead: EventActor, rival: EventActor, label: EventName): Parts {
  const { plan } = settings;
  const name = (key: string) => label(key, settings.language);
  const layers = eventLayers(id, settings, lead, rival, name);
  const markers: Marker[] = [];
  const sounds: AnimSound[] = [];
  for (const cue of eventCues(plan)) {
    const key = id + '-' + cue.key;
    if (plan.markers) markers.push({
      id: key, t: cue.at, label: name(eventCaption(plan, cue.label, true)),
      tagColor: plan.kind === 'mine' ? 'green' : plan.pairing && cue.label === 'guard' ? 'amber' : 'violet',
    });
    if (plan.sound && cue.sound) sounds.push(AnimSoundSchema.parse({ id: key, at: cue.at, sound: cue.sound, gain: cue.gain, rate: cue.rate }));
  }
  return { layers, markers, sounds };
}

const belongs = (prefix: string, id?: string) => !!id && (id === prefix || id.startsWith(prefix + '-'));
const matches = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 保存后重开也能核对。比较真实内容和顺序，不能只按 ID 前缀删除。允许换皮肤和装束，更新时从角色取回。 */
export function canReviseEvent(doc: AnimationDoc, id: string, label: EventName): boolean {
  const group = doc.layers.find((l) => l.id === id);
  if (!group || !eventGroup(group) || group.parent || !EventGroupId.safeParse(id).success) return false;
  const { plan } = group.eventSequence;
  if (eventEnd(plan) > MAX_ANIMATION_DURATION) return false;
  const lead = actor(doc, { layer: id + '-lead' });
  const rival = plan.kind === 'duel' ? actor(doc, { layer: id + '-rival' }) : lead;
  if (!lead || !rival) return false;
  const expected = parts(id, group.eventSequence, lead, rival, label);
  const start = doc.layers.indexOf(group);
  const owned = doc.layers.filter((l) => belongs(id, l.id));
  if (owned.length !== expected.layers.length || !matches(expected.layers, doc.layers.slice(start, start + owned.length))) return false;
  if (doc.layers.some((l) => !belongs(id, l.id) && belongs(id, l.parent))) return false;
  return matches(expected.sounds, doc.sounds.filter((s) => belongs(id, s.id))) &&
    matches(expected.markers, (doc.markers ?? []).filter((m) => belongs(id, m.id)));
}

function reserveId(doc: AnimationDoc) {
  const used = new Set<string>();
  for (const item of [...doc.layers, ...doc.sounds, ...(doc.markers ?? [])]) {
    const id = item.id?.match(/^(event-\d+)(?:-|$)/)?.[1];
    if (id) used.add(id);
  }
  for (let i = 1; ; i++) if (!used.has('event-' + i)) return 'event-' + i;
}

export function eventDurationIssue(doc: AnimationDoc, end: number): EventError | null {
  if (end > MAX_ANIMATION_DURATION) return 'length';
  if (typeof doc.duration !== 'number' && end > docDuration(doc)) return 'bound';
  return null;
}

/** 区别于“删组、保留子层”。只移除通过完整核对的编排，保留合成时长，不能截掉用户后加的片段。 */
export function removeEvent(doc: AnimationDoc, id: string, label: EventName): AnimationDoc | null {
  if (!canReviseEvent(doc, id, label)) return null;
  const keep = (item: { id?: string | undefined }) => !belongs(id, item.id);
  const next = { ...doc, layers: doc.layers.filter(keep), sounds: doc.sounds.filter(keep) };
  const markers = doc.markers?.filter(keep);
  if (markers?.length) next.markers = markers;
  else delete next.markers;
  return next;
}

/** 弹窗只看新场景，保留皮肤绑定，绝不装载原工程的脚本、其他场景或声音。 */
export function previewEvent(doc: AnimationDoc, input: EventInput, canvas: Canvas, language: EventSequence['language'], label: EventName): AnimationDoc | null {
  const parsed = EventInputSchema.safeParse(input);
  if (!parsed.success) return null;
  const { plan, replace } = parsed.data;
  const lead = actor(doc, parsed.data.lead);
  const rival = parsed.data.rival ? actor(doc, parsed.data.rival) : lead;
  if (!lead || !rival || eventEnd(plan) > MAX_ANIMATION_DURATION) return null;
  const settings: EventSequence = { version: 1, language, aspect: canvas.width / canvas.height, plan };
  const name = (key: string) => label(key, language);
  const skins = new Set([lead.skin, rival.skin].filter(isParamRef).map((ref) => ref.$param));
  return AnimationDocSchema.parse({
    ...newAnimationDoc(name(plan.kind), undefined, { blank: true, duration: eventEnd(plan) }),
    params: doc.params.filter((p) => p.type === 'skin' && skins.has(p.key)),
    layers: eventLayers(replace ?? reserveId(doc), settings, lead, rival, name),
  });
}

export function arrangeEvent(doc: AnimationDoc, input: EventInput, canvas: Canvas, language: EventSequence['language'], label: EventName):
  { doc: AnimationDoc; id: string } | { error: EventError } {
  const parsed = EventInputSchema.safeParse(input);
  if (!parsed.success || doc.cover) return { error: 'invalid' };
  const { plan, replace } = parsed.data;
  const end = eventEnd(plan);
  const error = eventDurationIssue(doc, end);
  if (error) return { error };
  const lead = actor(doc, parsed.data.lead);
  const rival = parsed.data.rival ? actor(doc, parsed.data.rival) : lead;
  if (!lead || !rival) return { error: 'missing' };
  if (replace && !canReviseEvent(doc, replace, label)) return { error: 'edited' };
  const id = replace ?? reserveId(doc);
  const settings: EventSequence = { version: 1, language, aspect: canvas.width / canvas.height, plan };
  const part = parts(id, settings, lead, rival, label);
  const index = replace ? doc.layers.findIndex((l) => l.id === replace) : doc.layers.length;
  const keep = (item: { id?: string | undefined }) => !replace || !belongs(replace, item.id);
  const layers = doc.layers.filter(keep);
  layers.splice(index, 0, ...part.layers);
  // 同一音效的随机变体取决于声明顺序。保留已有音效的插入位置，相同的声音列表直接复用。
  const first = replace ? doc.sounds.findIndex((s) => !keep(s)) : -1;
  const sounds = doc.sounds.filter(keep);
  sounds.splice(first < 0 ? sounds.length : first, 0, ...part.sounds);
  const markers = (doc.markers ?? []).filter(keep);
  for (const m of part.markers) {
    const next = markers.findIndex((other) => other.t > m.t);
    markers.splice(next < 0 ? markers.length : next, 0, m);
  }
  if (layers.length > MAX_LAYERS) return { error: 'layers' };
  if (sounds.length > MAX_SOUNDS) return { error: 'sounds' };
  if (markers.length > 64) return { error: 'markers' };
  const peak = compositionPeak(layers);
  if (peak > Math.min(compositionLimit(canvas), compositionCapacity(canvas)) && peak > compositionPeak(doc.layers)) return { error: 'capacity' };
  const duration = typeof doc.duration === 'number' ? Math.max(doc.duration, end) : doc.duration;
  const sameSounds = replace && matches(doc.sounds.filter((s) => !keep(s)), part.sounds);
  const next = { ...doc, duration, layers, sounds: sameSounds ? doc.sounds : sounds };
  if (!replace || !matches((doc.markers ?? []).filter((m) => !keep(m)), part.markers)) {
    if (markers.length) next.markers = markers;
    else if (replace) delete next.markers;
  }
  return { doc: next, id };
}
