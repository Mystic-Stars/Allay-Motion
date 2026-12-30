// 一批图层修改（外部客户端的 edit_layers）：在文档的副本上依次做，任何一步不成立就整批不做，返回能定位的问题。
// 每一步都复用编辑器自己的纯函数，规则（删父级、复制子孙、切换生物清字段……）和界面一致。
import type { LayerOperation } from '../local-animation';
import { attachLayer, type AttachError } from './attach';
import { applyBlockMotion, type BlockMotionError } from './cells';
import { clipRange, placeClip, saveClip, type ClipContent, type ClipError } from './clips';
import { compositionPath, outerForInside } from './composition-time';
import { KEY_EPSILON, keyIndexAt, keysOf, removeKey, round, scaleKeys, setKeyEase, setKeysEase, setTrackLoop, setValueAt, shiftKeys, type EaseEval, type KeyRef } from './edit';
import { groundPath, groundStructures, groundUnder, groundY, type GroundStructure } from './ground';
import { seatLayer, throwLayer, type FlightError, type RideError } from './flight';
import { fieldIssues, type FieldIssue } from './issues';
import { alignLayers, splitLayers, type LayerEditError } from './layer-edit';
import { duplicateLayers, groupLayers, moveLayer, removeLayer, ungroup, uniqueLayerId } from './layers';
import { hasLimbs, holdLimb, plantFeet, setBoneAim, setGaze, setLimb, strike, type LimbError } from './limbs';
import type { LocalRefs } from './local-refs';
import { addOverlay, mergeOverlay, removeOverlay, setOverlay, type OverlayError } from './overlays';
import { setPropValues } from './params';
import { docDuration, resolveDoc } from './resolve';
import { applyScenePreset, isScene, type PresetLight } from './scene3d';
import { smoothTracks } from './smooth';
import type { MeasuredBounds, SocketMatrix } from './stage-geometry';
import { ANIM_PROPS, isKeyed, LayerSchema, type AnimProp, type AnimationDoc, type Layer } from './schema';

export interface LayerEditOptions {
  /** 没给名字的新图层叫什么 */
  nameOf(type: string): string;
  copySuffix: string;
  ease: EaseEval;
  /** 客户端给的占位换回本机引用；schema 决定哪些位置是引用 */
  refs: LocalRefs;
  /** 画布和量出来的内容大小：对齐用 */
  output: { width: number; height: number; fps: number };
  measured?: MeasuredBounds | undefined;
  splitSuffix: string;
  lightNames: Record<PresetLight, string>;
  /** 已经读进来的结构：落地用 */
  structures: ReadonlyMap<string, GroundStructure>;
  /** 挂接用：第几步 → 那一刻引擎量出来的部位（写入前先问好） */
  sockets?: ReadonlyMap<number, { measured: MeasuredBounds; socket: SocketMatrix | null }> | undefined;
  /** 个人动作库里的动作；不是库里的编号返回 null */
  motion?: ((id: string) => ClipContent | null) | undefined;
  updateLayer(doc: AnimationDoc, layer: string, fields: Readonly<Record<string, unknown>>): AnimationDoc | null;
}

const CLIP_ERRORS: Record<ClipError, [path: string, message: string]> = {
  layer: ['id', 'only player, entity and model layers can use clips'],
  locked: ['id', 'the layer or one of its bones is locked'],
  clip: ['clip', 'unknown clip; use a built-in one, an id from clips in the document or a motion from list_motions'],
  target: ['clip', 'this clip has nothing that fits this layer. Built-in clips other than look need a humanoid; a model needs bone layers with matching names'],
  linked: ['id', 'every property this clip moves is linked to another layer'],
  tooMany: ['repeat', 'this would need more keyframes or clips than allowed'],
  empty: ['from', 'there are no keyframes to save in this range'],
};

const LIMB_ERRORS: Record<LimbError, [path: string, message: string]> = {
  layer: ['id', 'only players and humanoid entities have hands and feet to aim; use a bone layer for a model'],
  locked: ['id', 'the layer is locked'],
  target: ['target', 'the target must be another existing layer'],
  linked: ['id', 'the goal of this limb is linked to another layer; remove the link first'],
  gait: ['id', 'planting feet needs a walk or run action, a walking clip or keyed walking poses'],
  still: ['id', 'the character does not move in this range, so there are no steps to plant. Keyframe x, z or progress first'],
  tooMany: ['id', 'this would need more keyframes or layers than allowed; use a shorter range'],
};

const MOTION_ERRORS: Record<BlockMotionError, [path: string, message: string]> = {
  layer: ['id', 'only structure, cell and block layers have blocks to move'],
  locked: ['id', 'the layer is locked'],
  at: ['at', 'say which block of the structure: [x, y, z] from its lowest corner'],
  cell: ['at', 'there is no block here, or the structure was added in this same call; then call edit_layers again'],
  repeat: ['id', 'the blocks of a repeated structure cannot be animated one by one'],
  opens: ['motion', 'this block does not open. Doors, trapdoors, fence gates, chests, shulker boxes, barrels, levers and buttons do'],
  linked: ['id', 'this property is linked to another layer; remove the link first'],
  limit: ['id', 'this would need more keyframes or layers than allowed, or the property is bound to a parameter'],
};

const FLIGHT_ERRORS: Record<FlightError | RideError, [path: string, message: string]> = {
  layer: ['id', 'this layer cannot be thrown or seated. Parts, adjust layers, composite groups and layers with a path do not fly; only players and creatures ride'],
  locked: ['id', 'the layer is locked'],
  attached: ['id', 'it follows a part of a character. Take it off first: attach with to null, at the time it leaves the hand and split true'],
  linked: ['id', 'its position or rotation is linked, bound to a parameter, or follows a path; remove that first'],
  target: ['to', 'the target must be another existing layer in the same composite group'],
  here: ['to', 'the layer already is at the target'],
  time: ['duration', 'the flight would end after the animation; start earlier or make it shorter'],
  limit: ['id', 'this would need more keyframes than allowed'],
  seat: ['on', 'only boats and minecarts (entity layers in the same composite group) have seats'],
  full: ['on', 'every seat is taken'],
  loop: ['on', 'the vehicle is already attached to this character'],
};

const EDIT_ERRORS: Record<LayerEditError, [path: string, message: string]> = {
  interval: ['t', 'must be inside the time every one of these layers is visible, not at its start or end'],
  limit: ['ids', 'the animation would have too many layers'],
  copies: ['ids', 'layers with a repeater or per-character animation cannot be split'],
  selection: ['ids', 'none of these layers can be used: they are locked, not visible at this time, or too few (distribute needs three)'],
  cameraTarget: ['ids', 'the camera follows one of these layers, so moving it would move the view'],
  projection: ['ids', 'the camera angle does not allow this alignment'],
  bound: ['ids', 'the position is bound to a parameter'],
  linked: ['ids', 'the position is linked to another layer; remove the link first'],
  matteSource: ['ids', 'a layer uses one of these as its matte; split both together'],
};

const ATTACH_ERRORS: Record<Exclude<AttachError, LayerEditError>, [path: string, message: string]> = {
  layer: ['id', 'this layer cannot be attached, or it is not attached to anything'],
  host: ['to', 'must be a player, entity or model layer in the same composition, and not inside this layer'],
  part: ['part', 'name a part: head, body, rightHand, leftHand, rightFoot, leftFoot, tail, rightWing, leftWing or jaw, as far as the creature has it; for a model, a bone name'],
  locked: ['id', 'the layer is locked'],
  unready: ['to', 'where this part is could not be measured. The character must have been added in an earlier call and the model must have this bone; or pass snap true, which does not need it'],
};
const attachError = (e: AttachError): [path: string, message: string] => {
  if (e === 'bound') return ['id', 'its position, rotation or scale is bound to a parameter'];
  if (e === 'linked') return ['id', 'its position, rotation or scale is linked to another layer; remove the link first'];
  if (e === 'projection') return ['to', 'one of the parents has a scale of 0 at this time'];
  if (e === 'interval') return ['at', 'must be inside the time this layer is visible, not at its start or end'];
  return Object.hasOwn(ATTACH_ERRORS, e) ? ATTACH_ERRORS[e as keyof typeof ATTACH_ERRORS] : ['id', EDIT_ERRORS[e as LayerEditError][1]];
};

const OVERLAY_ERRORS: Record<OverlayError, [string, string]> = {
  clip: ['clip', 'unknown motion; use a built-in clip, an id from clips, or a motion from list_motions'],
  layer: ['id', 'only player and entity layers have motion overlays'],
  locked: ['id', 'the layer is locked'],
  full: ['id', 'the character already has four overlays; merge or remove one'],
  parts: ['parts', 'the motion moves none of these parts on this character'],
  slot: ['slot', 'there is no active overlay in this slot'],
  motion: ['slot', 'bake or disable the motion clips affecting these joints before merging the overlay'],
  linked: ['slot', 'the strength or a property to write is linked to another layer; remove the link first'],
  tooMany: ['clip', 'too many keyframes; use fewer repeats'],
};

/** 选出一个图层的一段关键帧 */
function keysIn(layer: Layer, { props, from = 0, to = Infinity }: { props?: readonly AnimProp[] | undefined; from?: number | undefined; to?: number | undefined }): KeyRef[] {
  return ANIM_PROPS.filter((p) => !props || props.includes(p)).flatMap((prop) => keysOf(layer.props[prop]).filter((k) => k.t >= from - KEY_EPSILON && k.t <= to + KEY_EPSILON).map((k) => ({ layer: layer.id, prop, t: k.t })));
}

const compositionOf = (doc: AnimationDoc, id: string) => compositionPath(doc, doc.layers.find((l) => l.id === id)?.parent ?? null).at(-1);

export type LayerEdit = { ok: true; doc: AnimationDoc; ids: string[]; notes?: string[] } | { ok: false; issues: FieldIssue[] };

export function applyLayerOperations(source: AnimationDoc, operations: readonly LayerOperation[], opts: LayerEditOptions): LayerEdit {
  let doc = structuredClone(source);
  const ids: string[] = [];
  const notes: string[] = [];
  for (const [i, op] of operations.entries()) {
    const at = ['operations', i];
    const fail = (path: PropertyKey[], message: string): LayerEdit => ({ ok: false, issues: [{ path: [...at, ...path].join('.'), message }] });
    if (op.op === 'add') {
      const input = opts.refs.restore(op.layer, LayerSchema, [...at, 'layer'].join('.'));
      if (input.issues.length > 0) return { ok: false, issues: input.issues };
      const type = typeof op.layer.type === 'string' ? op.layer.type : '';
      const parsed = LayerSchema.safeParse({ name: opts.nameOf(type), ...input.value, id: op.layer.id ?? uniqueLayerId(doc, type || 'layer') });
      if (!parsed.success) return { ok: false, issues: fieldIssues(parsed.error, [...at, 'layer']) };
      if (doc.layers.some((l) => l.id === parsed.data.id)) return fail(['layer', 'id'], `layer "${parsed.data.id}" already exists`);
      doc.layers.splice(op.index ?? doc.layers.length, 0, parsed.data);
      ids.push(parsed.data.id);
      continue;
    }
    if ('ids' in op) {
      const unknown = op.ids.findIndex((x) => !doc.layers.some((l) => l.id === x));
      if (unknown >= 0) return fail(['ids', unknown], `unknown layer "${op.ids[unknown]!}"`);
      const inside = compositionOf(doc, op.ids[0]!);
      if (op.op === 'group') {
        const made = groupLayers(doc, op.ids, op.name ?? opts.nameOf('group'), op.composite);
        if (!made) return fail(['ids'], op.composite ? 'a composite group needs unlocked layers with the same parent, and no bones' : 'bones cannot be grouped');
        doc = made.doc;
        ids.push(made.id);
        continue;
      }
      if (op.ids.some((x) => compositionOf(doc, x) !== inside)) return fail(['ids'], 'these layers are in different composite groups, which have their own time');
      const t = op.t ?? 0;
      const edited = op.op === 'split'
        ? splitLayers(doc, op.ids, t, opts.splitSuffix, inside?.length ?? docDuration(doc))
        : alignLayers(doc, op.ids, op.to, t, opts.output, opts.ease, { raw: doc, outer: outerForInside(inside ? compositionPath(doc, inside.id) : [], t, docDuration(doc), opts.output.fps, opts.ease, t), ...(opts.measured && { measured: opts.measured }) });
      if ('error' in edited) return fail([EDIT_ERRORS[edited.error][0]], EDIT_ERRORS[edited.error][1]);
      doc = edited.doc;
      if (op.op === 'split') ids.push(...edited.ids);
      continue;
    }
    const layer = doc.layers.find((l) => l.id === op.id);
    if (!layer) return fail(['id'], `unknown layer "${op.id}"`);
    let next: AnimationDoc | null;
    switch (op.op) {
      case 'remove':
        next = removeLayer(doc, op.id);
        break;
      case 'move':
        next = moveLayer(doc, op.id, op.index);
        break;
      case 'duplicate': {
        const copy = duplicateLayers(doc, [op.id], opts.copySuffix);
        if (copy) ids.push(...copy.ids);
        next = copy?.doc ?? null;
        break;
      }
      case 'setKey':
      case 'removeKey': {
        const track = layer.props[op.prop];
        if (layer.links?.[op.prop]) return fail(['prop'], `"${op.prop}" is linked to another layer; remove the link first`);
        if (op.op === 'removeKey') {
          const index = keyIndexAt(track, op.t);
          if (index < 0) return fail(['t'], 'there is no keyframe at this time');
          const rest = removeKey(track, index);
          if (rest === undefined) delete layer.props[op.prop];
          else layer.props[op.prop] = rest;
        } else {
          let set = setValueAt(isKeyed(track) ? track : { keys: [{ t: op.t, v: op.v }] }, op.t, op.v);
          if (op.ease !== undefined) set = setKeyEase(set, keyIndexAt(set, op.t), op.ease) ?? set;
          layer.props[op.prop] = set;
        }
        next = doc;
        break;
      }
      case 'placeClip': {
        const { op: _op, id: _id, clip, ...rest } = op;
        const placed = placeClip(doc, op.id, opts.motion?.(clip) ?? clip, rest, opts.ease);
        if ('error' in placed) return fail([CLIP_ERRORS[placed.error][0]], CLIP_ERRORS[placed.error][1]);
        ids.push(...placed.added);
        next = placed.doc;
        break;
      }
      case 'addOverlay':
      case 'setOverlay':
      case 'removeOverlay':
      case 'mergeOverlay': {
        const { op: _op, id: _id, ...rest } = op;
        const changed = 'clip' in rest ? addOverlay(doc, op.id, opts.motion?.(rest.clip) ?? rest.clip, { ...rest, name: rest.name ?? rest.clip })
          : op.op === 'setOverlay' ? setOverlay(doc, op.id, op.slot, op)
            : op.op === 'mergeOverlay' ? mergeOverlay(doc, op.id, op.slot, opts.ease) : removeOverlay(doc, op.id, rest.slot);
        if ('error' in changed) return fail([OVERLAY_ERRORS[changed.error][0]], OVERLAY_ERRORS[changed.error][1]);
        next = changed.doc;
        break;
      }
      case 'saveClip': {
        const range = clipRange(doc, op.id);
        const saved = saveClip(doc, op.id, { name: op.name, from: op.from ?? range?.from ?? 0, to: op.to ?? range?.to ?? 0 }, opts.ease);
        if ('error' in saved) return fail([CLIP_ERRORS[saved.error][0]], CLIP_ERRORS[saved.error][1]);
        ids.push(saved.id);
        next = saved.doc;
        break;
      }
      case 'setIk':
      case 'holdLimb':
      case 'plantFeet': {
        if (op.op === 'setIk' && layer.type !== 'bone' && !op.limb) return fail(['limb'], 'name the limb: rightHand, leftHand, rightFoot or leftFoot');
        if (op.op !== 'setIk' && !hasLimbs(layer)) return fail(['id'], LIMB_ERRORS.layer[1]);
        const resolved = resolveDoc(doc);
        const under = op.op === 'plantFeet' ? groundStructures(resolved, op.id) : [];
        if (under.some((s) => !opts.structures.has(s.structure))) return fail(['id'], 'the structure was added in this same call; call edit_layers again for plantFeet');
        const set = op.op === 'plantFeet' ? plantFeet(doc, op.id, op, opts.ease, groundUnder(resolved, op.id, opts.ease, new Map([...opts.structures, ...under.map((s) => [s.layer, opts.structures.get(s.structure)!] as const)])))
          : op.op === 'holdLimb' ? holdLimb(doc, op.id, op.limb, op.at, op.to, opts.ease)
            : layer.type === 'bone' ? setBoneAim(doc, op.id, op)
              : setLimb(doc, op.id, op.limb!, op, op.at ?? 0, opts.ease);
        if ('error' in set && op.op === 'plantFeet' && set.error === 'target') return fail(['id'], 'a foot is following another layer. Switch it to a fixed point first');
        if ('error' in set && op.op === 'plantFeet' && set.error === 'linked') return fail(['id'], 'a target or body height has a link, binding or loop. Remove it first');
        if ('error' in set) return fail([LIMB_ERRORS[set.error][0]], LIMB_ERRORS[set.error][1]);
        ids.push(...set.added);
        if (op.op === 'setIk' && layer.type === 'bone' && op.on !== false && (op.create !== undefined || (!op.target && (!layer.ik || op.target === null)))) notes.push(`operations.${i}: the goal of "${op.id}" starts at the origin of its model layer, not at the end of the bone, because the shape of the model is not known here. ${op.create === undefined ? 'Set goalX, goalY and goalZ of this layer' : `Move layer "${set.added[0]!}"`} to where the end of the bone should be`);
        next = set.doc;
        break;
      }
      case 'setGaze': {
        const { op: _op, id: _id, at: when, ...settings } = op;
        const set = setGaze(doc, op.id, settings, when ?? 0, opts.ease);
        if ('error' in set) return fail([LIMB_ERRORS[set.error][0]], set.error === 'layer' ? 'only players and entities with a head can look at something' : LIMB_ERRORS[set.error][1]);
        ids.push(...set.added);
        next = set.doc;
        break;
      }
      case 'strike': {
        const set = strike(doc, op.id, op.kind, op.at, opts.ease);
        if ('error' in set) return fail([LIMB_ERRORS[set.error][0]], set.error === 'layer' ? 'only players and entities can be struck' : LIMB_ERRORS[set.error][1]);
        next = set.doc;
        break;
      }
      case 'attach': {
        const known = opts.sockets?.get(i);
        const length = compositionOf(doc, op.id)?.length ?? docDuration(doc);
        const set = attachLayer(doc, op.id, { to: op.to, part: op.part, t: op.at ?? 0, snap: op.snap, measured: known?.measured, socket: known?.socket, ...(op.split && { split: { suffix: opts.splitSuffix, duration: length } }) }, opts.ease);
        if ('error' in set) {
          const [path, message] = attachError(set.error);
          return fail([path], message);
        }
        if (set.id !== op.id) ids.push(set.id);
        next = set.doc;
        break;
      }
      case 'setLoop': {
        if (layer.links?.[op.prop]) return fail(['prop'], `"${op.prop}" is linked to another layer; remove the link first`);
        const set = setTrackLoop(layer.props[op.prop], op);
        if (!set) return fail(['prop'], `"${op.prop}" has no keyframes to loop`);
        layer.props[op.prop] = set;
        next = doc;
        break;
      }
      case 'smoothKeys':
        if (layer.locked) return fail(['id'], 'the layer is locked');
        next = smoothTracks(doc, keysIn(layer, op), op.ends ?? 'stop', opts.ease);
        if (!next) return fail(['id'], 'nothing to smooth here: no linear stretch between keyframes with different values, or it is smooth already, or the property is linked');
        break;
      case 'setEase':
      case 'shiftKeys':
      case 'scaleKeys': {
        if (layer.locked) return fail(['id'], 'the layer is locked');
        const keys = keysIn(layer, op);
        if (keys.length === 0) return fail(['id'], 'there are no keyframes in this selection');
        const length = compositionOf(doc, op.id)?.length ?? docDuration(doc);
        next = op.op === 'setEase' ? setKeysEase(doc, keys, op.ease)
          : (op.op === 'shiftKeys' ? shiftKeys(doc, keys, op.by, length) : scaleKeys(doc, keys, op.pivot ?? Math.min(...keys.map((k) => k.t)), op.factor, length))?.doc ?? null;
        if (!next) return fail([op.op === 'setEase' ? 'id' : op.op === 'shiftKeys' ? 'by' : 'factor'], op.op === 'setEase' ? 'these keyframes are linked or bound and cannot be changed' : 'the keyframes would leave the animation or land on other keyframes of the same track');
        break;
      }
      case 'ungroup':
        next = ungroup(doc, op.id);
        if (!next) return fail(['id'], layer.type === 'group' ? 'the group has its own position, rotation, scale or opacity; set them back to the defaults first' : 'is not a group');
        break;
      case 'blockMotion': {
        const home = layer.type === 'cell' ? layer.parent : op.id;
        const resolved = resolveDoc(doc).layers.find((l) => l.id === home);
        const moved = applyBlockMotion(doc, op.id, op, opts.ease, resolved?.type === 'structure' ? (opts.structures.get(resolved.structure)?.data ?? null) : null, (state) => state.replace(/^.*?:|\[.*$/g, ''));
        if ('error' in moved) return fail([MOTION_ERRORS[moved.error][0]], MOTION_ERRORS[moved.error][1]);
        if (moved.added) ids.push(moved.id);
        next = moved.doc;
        break;
      }
      case 'throw': {
        const to = typeof op.to === 'string' ? { layer: op.to } : { x: op.to[0], y: op.to[1], z: op.to[2] };
        const flown = throwLayer(doc, op.id, { t: op.t, to, duration: op.duration, height: op.height }, opts.ease);
        if ('error' in flown) return fail([FLIGHT_ERRORS[flown.error][0]], FLIGHT_ERRORS[flown.error][1]);
        next = flown.doc;
        break;
      }
      case 'ride': {
        const seated = seatLayer(doc, op.id, op.on);
        if ('error' in seated) return fail([FLIGHT_ERRORS[seated.error][0]], FLIGHT_ERRORS[seated.error][1]);
        next = seated.doc;
        break;
      }
      case 'scenePreset':
        next = isScene(layer) ? applyScenePreset(doc, op.id, op.preset, opts.lightNames, op.look) : null;
        if (!next) return fail(['id'], 'is not a 3D scene (a composite group with scene3d true and a perspective camera)');
        break;
      case 'ground': {
        if (layer.locked) return fail(['id'], 'the layer is locked');
        if (!op.path && layer.links?.y) return fail(['id'], '"y" is linked to another layer; remove the link first');
        const resolved = resolveDoc(doc);
        const under = groundStructures(resolved, op.id);
        if (under.some((s) => !opts.structures.has(s.structure))) return fail(['id'], 'the structure was added in this same call; call edit_layers again for ground');
        const loaded = new Map([...opts.structures, ...under.map((s) => [s.layer, opts.structures.get(s.structure)!] as const)]);
        const role = resolved.layers.find((l) => l.id === op.id)!;
        const end = compositionOf(doc, op.id)?.length ?? docDuration(doc);
        const path = op.path ? groundPath(resolved, op.id, Math.max(0, role.from ?? 0), Math.min(end, role.to ?? Infinity), opts.ease, loaded) : null;
        const y = op.path ? null : groundY(resolved, op.id, op.t ?? 0, opts.ease, loaded);
        if (!path && y === null) return fail(['id'], 'there is no structure or block under this character to stand on');
        if (path) {
          layer.props.y = path.length > 1 && path.some((k) => k.v !== path[0]!.v) ? { keys: path } : path[0]!.v;
          if (layer.links) delete layer.links.y;
          next = doc;
        } else next = setPropValues(doc, op.id, { y: round(y!, 2) }, op.t ?? 0) ?? doc;
        break;
      }
      case 'update': {
        const schema = LayerSchema.options.find((o) => o.shape.type.value === layer.type) ?? LayerSchema;
        const input = opts.refs.restore(op.fields, schema, [...at, 'fields'].join('.'));
        if (input.issues.length > 0) return { ok: false, issues: input.issues };
        const { parent, props, ...fields } = input.value;
        for (const key of ['id', 'type']) if (key in fields) return fail(['fields', key], `${key} cannot be changed`);
        next = opts.updateLayer(doc, op.id, fields);
        const target = next?.layers.find((l) => l.id === op.id) as (Layer & Record<string, unknown>) | undefined;
        if (!next || !target) break;
        if (parent !== undefined && parent !== (layer.parent ?? null) && !('attach' in fields)) delete target.attach;
        if (parent === null) delete target.parent;
        else if (parent !== undefined) Object.assign(target, { parent });
        // props 逐条合并：只写要改的属性，null 去掉那一条（回到默认值）
        if (props !== undefined) {
          if (typeof props !== 'object' || props === null || Array.isArray(props)) return fail(['fields', 'props'], 'must be an object');
          for (const [k, v] of Object.entries(props)) {
            const tracks = target.props as Record<string, unknown>;
            // 链接着的属性画面用链接算，改了也看不到
            if (Object.hasOwn(target.links ?? {}, k)) return fail(['fields', 'props', k], `"${k}" is linked to another layer; remove the link first`);
            if (v === null) delete tracks[k];
            else tracks[k] = v;
          }
        }
        const parsed = LayerSchema.safeParse(target);
        if (!parsed.success) return { ok: false, issues: fieldIssues(parsed.error, [...at, 'fields']) };
        next.layers[next.layers.indexOf(target)] = parsed.data;
        break;
      }
    }
    if (!next) return fail([], 'this change is not possible');
    doc = next;
  }
  return { ok: true, doc, ids, ...(notes.length > 0 && { notes }) };
}
