// 动作叠加层（docs/animation-editor.md 6.22.2）：在角色原来的动作上再叠一段，只影响选中的部位，强度是普通的属性（overlay1–overlay4），能打关键帧。
// 原来的关键帧不动；合并才把结果写回去。求值规则和 runtime.template.js 的 overlayPass 相同（T-ANIM-MOVL 核对）。
import { finishKeys, insertKey, key, mirrorTracks, stretchKeys, unrollTrack, clipDefaults, clipOf, isRole, type ClipContent } from './clips';
import { KEY_EPSILON, propValue, round, sampleTrack, type EaseEval, type ResolvedTrack } from './edit';
import { motionChannels, motionCycleTime } from './motion-math';
import { docDuration, resolveDoc, type ResolvedLayer } from './resolve';
import { BEND_OF, jointsOf, OVERLAY_SLOTS, type JOINTS } from './roles';
import { isKeyed, MAX_ANIMATION_DURATION, MAX_KEYS, OVERLAY_POSE, PROP_DEFAULTS, type AnimationDoc, type AnimProp, type ClipKey, type Layer, type Overlay, type OverlayTracks } from './schema';

type Part = (typeof JOINTS)[number];
type RoleLayer = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;
export type OverlayError = 'clip' | 'layer' | 'locked' | 'full' | 'parts' | 'slot' | 'linked' | 'tooMany' | 'motion';

export const overlayProp = (slot: number) => `overlay${slot as 1 | 2 | 3 | 4}` as const;
/** 上半身：叠一段动作时缺省只影响这些 */
export const UPPER: readonly Part[] = ['head', 'body', 'rightArm', 'leftArm'];
const BENT = new Map(Object.entries(BEND_OF).map(([part, prop]) => [prop as string, part as Part]));
/** 一条姿势属性属于哪个部位；弯肘、弯膝跟着手臂和腿 */
export const partOf = (prop: string): Part => BENT.get(prop) ?? (prop.slice(0, -1) as Part);
/** 叠加层写了哪些部位 */
export const overlayParts = (o: { tracks: OverlayTracks }): Part[] => [...new Set(Object.keys(o.tracks).map(partOf))];
const covers = (o: Overlay, part: Part) => !o.off && (!o.parts || o.parts.includes(part));

const weightOf = (l: RoleLayer, slot: number, t: number, solve: EaseEval) => Math.min(1, Math.max(0, propValue(l, overlayProp(slot), t, solve)));

/** 姿势属性算上叠加层以后的值 */
export function poseValue(l: RoleLayer, prop: AnimProp, t: number, solve: EaseEval): number {
  let v = propValue(l, prop, t, solve);
  for (const o of l.overlays ?? []) {
    const keys = (o.tracks as Partial<Record<string, ClipKey[]>>)[prop];
    if (!keys || !covers(o, partOf(prop))) continue;
    const w = weightOf(l, o.slot, t, solve);
    const own = sampleTrack({ keys }, 0, motionCycleTime(o, t), solve);
    v = o.mode === 'add' ? v + own * w : v + (own - v) * w;
  }
  return v;
}

/** 行走、奔跑自带的摆动还剩多少（0–1）：玩家身上被换掉的部位跟着让开；生物的步态在模型里，不受影响 */
export function gaitShare(l: RoleLayer, part: Part, t: number, solve: EaseEval): number {
  if (l.type !== 'player') return 1;
  let share = 1;
  for (const o of l.overlays ?? []) if (o.mode !== 'add' && covers(o, part) && overlayParts(o).includes(part)) share *= 1 - weightOf(l, o.slot, t, solve);
  return share;
}

/** 玩家行走、奔跑时一个部位绕 x 轴的摆动（度），同运行时 */
export function playerGait(l: RoleLayer, part: Part, t: number, solve: EaseEval): number {
  if (l.action !== 'walk' && l.action !== 'run') return 0;
  const run = l.action === 'run';
  const swing = (Math.cos(t * l.speed * (run ? 1.65 : 1) * Math.PI * 2) * Math.min(1, Math.max(0, propValue(l, 'stride', t, solve))) * (run ? 0.9 : 0.55) * 180) / Math.PI;
  return part === 'rightArm' ? -swing : part === 'leftArm' ? swing : part === 'rightLeg' ? swing * 1.4 : part === 'leftLeg' ? -swing * 1.4 : 0;
}

// ---- 改文档 ----

export interface OverlayOptions {
  at: number;
  name: string;
  mode?: 'replace' | 'add' | undefined;
  parts?: readonly Part[] | undefined;
  speed?: number | undefined;
  repeat?: number | undefined;
  mirror?: boolean | undefined;
  fadeIn?: number | undefined;
  hold?: number | undefined;
  fadeOut?: number | undefined;
}
type EditableRole = Extract<Layer, { type: 'player' | 'entity' }>;
type Result = { doc: AnimationDoc; slot: number } | { error: OverlayError };

function open(source: AnimationDoc, id: string): { doc: AnimationDoc; layer: EditableRole; shown: RoleLayer } | { error: OverlayError } {
  const doc = structuredClone(source);
  const layer = doc.layers.find((l) => l.id === id);
  const shown = resolveDoc(source).layers.find((l) => l.id === id);
  if (!layer || !shown || (layer.type !== 'player' && layer.type !== 'entity') || !isRole(shown)) return { error: 'layer' };
  return layer.locked ? { error: 'locked' } : { doc, layer, shown };
}

/** 叠一段动作。整个角色的位移和转向不叠，只取关节。强度从 0 过渡到 1，做完再回到 0（停在最后姿势的动作不回） */
export function addOverlay(source: AnimationDoc, id: string, from: string | ClipContent, o: OverlayOptions): Result {
  const target = open(source, id);
  if ('error' in target) return target;
  const { doc, layer, shown } = target;
  const clip = typeof from === 'string' ? clipOf(source, from) : from;
  if (!clip) return { error: 'clip' };
  const slot = Array.from({ length: OVERLAY_SLOTS }, (_, i) => i + 1).find((n) => !layer.overlays?.some((x) => x.slot === n));
  if (!slot) return { error: 'full' };
  const defaults = typeof from === 'string' ? clipDefaults(from) : { fadeIn: 0.15, fadeOut: 0.2, repeat: 1 };
  const { at, speed = 1, repeat = 1, hold = 0, fadeOut = defaults.fadeOut } = o;
  if (!(speed >= 0.1 && speed <= 10) || !Number.isInteger(repeat) || repeat < 1 || repeat > 100) return { error: 'clip' };
  const length = (clip.length * repeat) / speed;
  const joints = jointsOf(shown);
  const tracks = Object.fromEntries(Object.entries(o.mirror ? mirrorTracks(clip.tracks) : clip.tracks)
    .filter(([p]) => OVERLAY_POSE.some((k) => k === p) && joints.includes(partOf(p)))
    .map(([p, keys]) => [p, structuredClone(keys)])) as OverlayTracks;
  const all = overlayParts({ tracks });
  // 有上半身的动作缺省只叠上半身：走路时挥手，腿照走
  const upper = all.filter((p) => UPPER.includes(p));
  const parts = o.parts ? all.filter((p) => o.parts!.includes(p)) : upper.length > 0 ? upper : all;
  if (parts.length === 0) return { error: 'parts' };
  if (Object.values(tracks).some((keys) => keys.length > MAX_KEYS)) return { error: 'tooMany' };
  layer.overlays = [...(layer.overlays ?? []), { slot, name: o.name, at, length: clip.length, repeat, speed, mode: o.mode ?? 'replace', ...(parts.length < all.length && { parts }), tracks }];
  const end = Math.min(MAX_ANIMATION_DURATION, at + length + hold);
  const rise = Math.min(o.fadeIn ?? defaults.fadeIn, length, MAX_ANIMATION_DURATION - at);
  const weight: ClipKey[] = rise > KEY_EPSILON ? [key(at, 0, 'cubicInOut'), key(at + rise, 1)] : at > KEY_EPSILON ? [key(0, 0, 'hold'), key(at, 1)] : [key(0, 1)];
  if (fadeOut > KEY_EPSILON && end < MAX_ANIMATION_DURATION) {
    if (end - weight.at(-1)!.t > KEY_EPSILON) weight.push(key(end, 1));
    weight.at(-1)!.ease = 'cubicInOut';
    const back = Math.min(MAX_ANIMATION_DURATION, end + fadeOut);
    if (round(back) > round(weight.at(-1)!.t)) weight.push(key(back, 0));
  }
  layer.props[overlayProp(slot)] = weight.length === 1 ? weight[0]!.v : { keys: weight.map((k) => ({ ...k, t: round(k.t) })) };
  return { doc, slot };
}

export interface OverlayPatch {
  name?: string | undefined;
  mode?: 'replace' | 'add' | undefined;
  parts?: readonly Part[] | undefined;
  off?: boolean | undefined;
  at?: number | undefined;
}

/** 改名、换叠法、换部位、关掉、挪时间（强度的关键帧跟着挪） */
export function setOverlay(source: AnimationDoc, id: string, slot: number, patch: OverlayPatch): Result {
  const target = open(source, id);
  if ('error' in target) return target;
  const { doc, layer } = target;
  const o = layer.overlays?.find((x) => x.slot === slot);
  if (!o) return { error: 'slot' };
  if (patch.name !== undefined) o.name = patch.name;
  if (patch.mode !== undefined) o.mode = patch.mode;
  if (patch.off !== undefined) {
    if (patch.off) o.off = true;
    else delete o.off;
  }
  if (patch.parts) {
    const all = overlayParts(o);
    const parts = all.filter((p) => patch.parts!.includes(p));
    if (parts.length === 0) return { error: 'parts' };
    if (parts.length < all.length) o.parts = parts;
    else delete o.parts;
  }
  if (patch.at !== undefined && patch.at !== o.at) {
    const by = patch.at - o.at;
    o.at = patch.at;
    const weight = layer.props[overlayProp(slot)];
    if (isKeyed(weight)) {
      const moved = weight.keys.map((k) => ({ ...k, t: round(k.t + by) }));
      // 挪出两头的键：只留边上那一个，值照旧
      const inside = moved.filter((k) => k.t > 0 && k.t < MAX_ANIMATION_DURATION);
      const first = moved.findLast((k) => k.t <= 0);
      const last = moved.find((k) => k.t >= MAX_ANIMATION_DURATION);
      weight.keys = [...(first ? [{ ...first, t: 0 }] : []), ...inside, ...(last ? [{ ...last, t: MAX_ANIMATION_DURATION }] : [])];
    }
  }
  return { doc, slot };
}

function dropSlot(layer: EditableRole, slot: number): void {
  const rest = layer.overlays?.filter((x) => x.slot !== slot) ?? [];
  if (rest.length > 0) layer.overlays = rest;
  else delete layer.overlays;
  const prop = overlayProp(slot);
  delete layer.props[prop];
  if (layer.links) {
    delete layer.links[prop];
    if (Object.keys(layer.links).length === 0) delete layer.links;
  }
}

export function removeOverlay(source: AnimationDoc, id: string, slot: number): Result {
  const target = open(source, id);
  if ('error' in target) return target;
  if (!target.layer.overlays?.some((x) => x.slot === slot)) return { error: 'slot' };
  dropSlot(target.layer, slot);
  return { doc: target.doc, slot };
}

/** 逐点取样时一秒取几个，去掉多余点时允许差多少度 */
const STEP = 1 / 120;
const TOLERANCE = 0.05;

/** 把一串点里能用直线代替的去掉 */
function thin(points: readonly ClipKey[]): ClipKey[] {
  const keep = new Set([0, points.length - 1]);
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [i, j] = span;
    const [a, b] = [points[i]!, points[j]!];
    let far = -1;
    let most = TOLERANCE;
    for (let k = i + 1; k < j; k++) {
      const p = points[k]!;
      const off = Math.abs(p.v - (a.v + ((b.v - a.v) * (p.t - a.t)) / (b.t - a.t)));
      if (off > most) [far, most] = [k, off];
    }
    if (far > 0) {
      keep.add(far);
      spans.push([i, far], [far, j]);
    }
  }
  return points.filter((_, i) => keep.has(i));
}

/**
 * 合并到关键帧：这一层和它下面开着的几层依次写进角色自己的轨道，画面不变，然后去掉这几层。
 * 强度不变或只有强度在变的一段，原来的键和缓动照搬；两样都在变、或要抵掉步态摆动的一段逐点取样。
 */
export function mergeOverlay(source: AnimationDoc, id: string, slot: number, solve: EaseEval): Result {
  const first = open(source, id);
  if ('error' in first) return first;
  const index = first.layer.overlays?.findIndex((x) => x.slot === slot) ?? -1;
  if (index < 0) return { error: 'slot' };
  if (first.layer.overlays![index]!.off) return { error: 'slot' };
  let doc = source;
  for (const o of first.layer.overlays!.slice(0, index + 1)) {
    if (o.off) continue;
    const next = mergeLowest(doc, id, o.slot, solve);
    if ('error' in next) return next;
    doc = next.doc;
  }
  return { doc, slot };
}

function mergeLowest(source: AnimationDoc, id: string, slot: number, solve: EaseEval): Result {
  const target = open(source, id);
  if ('error' in target) return target;
  const { doc, layer, shown } = target;
  const o = shown.overlays!.find((x) => x.slot === slot)!;
  const prop = overlayProp(slot);
  if (layer.links?.[prop]) return { error: 'linked' };
  const until = Math.min(MAX_ANIMATION_DURATION, Math.max(docDuration(source), o.at + o.length * (o.repeat ?? 1) / (o.speed ?? 1)));
  const flat = (track: ResolvedTrack | undefined, fallback: number) => (typeof track === 'object' ? unrollTrack({ keys: track.keys.map((k) => key(k.t, k.v, k.ease)), loop: track.loop }, until, solve) : [key(0, track ?? fallback)]);
  const weight = flat(shown.props[prop], 1);
  if (!weight) return { error: 'tooMany' };
  const strength = (t: number) => Math.min(1, Math.max(0, sampleTrack({ keys: weight }, 1, t, solve)));
  const walking = shown.type === 'player' && o.mode !== 'add' && (shown.action === 'walk' || shown.action === 'run');
  // 摆动只写在 x 轴上：片段没写 x 轴的手臂和腿，也要把摆动抵掉
  const props = new Set(Object.keys(o.tracks).filter((p) => covers(o, partOf(p))));
  if (walking) for (const part of overlayParts(o)) if (covers(o, part) && part !== 'head' && part !== 'body') props.add(`${part}X`);
  // 实例在普通属性之后、叠加层之前计算。直接把上层烘到实例下面会改变叠放顺序。
  if (shown.motionClips) {
    const channels = motionChannels(shown, () => () => 0);
    if ([...props].some((p) => channels.has(p as AnimProp))) return { error: 'motion' };
  }
  for (const name of props) {
    const p = name as keyof OverlayTracks;
    if (layer.links?.[p]) return { error: 'linked' };
    const base = flat(shown.props[p], PROP_DEFAULTS[p]);
    if (!base) return { error: 'tooMany' };
    const sourceKeys = o.tracks[p];
    if (sourceKeys && (sourceKeys.length - 1) * (o.repeat ?? 1) > MAX_KEYS * 2) return { error: 'tooMany' };
    const own = sourceKeys && stretchKeys(sourceKeys, o.length, o.speed ?? 1, o.repeat ?? 1, false).map((k) => ({ ...k, t: k.t + o.at }));
    const swings = walking && p.endsWith('X') && !p.startsWith('head') && !p.startsWith('body');
    const was = (t: number) => sampleTrack({ keys: base }, 0, t, solve);
    const over = (t: number) => (own ? sampleTrack({ keys: own }, 0, t, solve) : was(t));
    const value = (t: number, w = strength(t)) => {
      const v = o.mode === 'add' ? was(t) + over(t) * w : was(t) + (over(t) - was(t)) * w;
      return swings ? v - playerGait(shown, partOf(p), t, solve) * w : v;
    };
    const times = [...new Set([0, until, ...base.map((k) => k.t), ...(own ?? []).map((k) => k.t), ...weight.map((k) => k.t)].map((t) => round(t)))].filter((t) => t >= 0 && t <= Math.max(until, base.at(-1)!.t)).sort((a, b) => a - b);
    const cut = (keys: readonly ClipKey[]) => times.reduce((all, t) => insertKey(all, t, solve), [...keys]);
    const [bases, owns, weights] = [cut(base), own ? cut(own) : null, cut(weight)];
    /** 这一段从哪个值到哪个值、怎么走；不在键的范围里就是不动 */
    const leg = (keys: readonly ClipKey[] | null, a: number, b: number) => {
      const i = keys?.findLastIndex((k) => k.t <= a + KEY_EPSILON / 2) ?? -1;
      const [k, next] = [keys?.[i], keys?.[i + 1]];
      if (!k || !next || next.t > b + KEY_EPSILON) return { still: true, ease: undefined, jump: false };
      return { still: k.v === next.v || k.ease === 'hold', ease: k.ease, jump: k.ease === 'hold' && k.v !== next.v };
    };
    const out: ClipKey[] = [];
    const put = (k: ClipKey) => {
      if (out.length > 0 && k.t - out.at(-1)!.t < 1e-4) out.pop();
      out.push(k);
    };
    for (let i = 0; i < times.length - 1; i++) {
      const [a, b] = [times[i]!, times[i + 1]!];
      const [x, y, z] = [leg(bases, a, b), leg(owns, a, b), leg(weights, a, b)];
      const w = strength(a);
      const jumps = x.jump || y.jump || z.jump;
      const gone = z.still && w === 0;
      const moving = [...(x.still || (z.still && w === 1 && o.mode !== 'add') ? [] : [x]), ...(y.still || gone ? [] : [y]), ...(z.still ? [] : [z])];
      const dense = moving.length > 1 || (jumps && moving.length > 0) || (swings && !gone);
      const [from, to, ease] = [value(a), value(b), moving[0]?.ease];
      // 拆开过的缓动是近似的：核对一遍，差得多就逐点取样
      const close = dense || jumps || [0.15, 0.3, 0.5, 0.7, 0.85].every((x) => Math.abs(from + (to - from) * solve(ease)(x) - value(a + (b - a) * x)) < 0.3);
      if (!dense && close) put(key(a, from, jumps ? 'hold' : ease));
      else {
        const n = Math.max(2, Math.ceil((b - a) / STEP));
        // 跳变在这一段的末尾：最后一点取跳之前的值
        const points = Array.from({ length: n + 1 }, (_, j) => (j < n ? a + ((b - a) * j) / n : jumps ? b - KEY_EPSILON * 1.2 : b)).map((t) => key(t, value(t)));
        for (const k of thin(points).slice(0, jumps ? undefined : -1)) put(k);
      }
    }
    put(key(times.at(-1)!, value(times.at(-1)!)));
    // 值没有变过的一串只留一个
    const lean = out.filter((k, i) => i === 0 || i === out.length - 1 || !(k.v === out[i - 1]!.v && k.v === out[i + 1]!.v && k.ease !== 'hold' && out[i - 1]!.ease !== 'hold'));
    const raw = layer.props[p];
    const track = finishKeys(lean, isKeyed(raw) && typeof shown.props[p] === 'object' ? raw.keys.map((k, i) => ({ ...k, shown: (shown.props[p] as { keys: ClipKey[] }).keys[i]!.v })) : []);
    if (!track) return { error: 'tooMany' };
    layer.props[p] = isKeyed(track) && track.keys.every((k) => k.v === track.keys[0]!.v) ? track.keys[0]!.v : track;
  }
  dropSlot(layer, slot);
  return { doc, slot };
}
