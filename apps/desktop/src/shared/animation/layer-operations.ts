// 一批图层修改（外部客户端的 edit_layers）：在文档的副本上依次做，任何一步不成立就整批不做，返回能定位的问题。
// 每一步都复用编辑器自己的纯函数，规则（删父级、复制子孙、切换生物清字段……）和界面一致。
import type { LayerOperation } from '../local-animation';
import { clipRange, placeClip, saveClip, type ClipError } from './clips';
import { keyIndexAt, removeKey, setKeyEase, setTrackLoop, setValueAt, type EaseEval } from './edit';
import { fieldIssues, type FieldIssue } from './issues';
import { duplicateLayers, moveLayer, removeLayer, uniqueLayerId } from './layers';
import { hasLimbs, holdLimb, plantFeet, setBoneAim, setLimb, type LimbError } from './limbs';
import type { LocalRefs } from './local-refs';
import { isKeyed, LayerSchema, type AnimationDoc, type Layer } from './schema';

export interface LayerEditOptions {
  /** 没给名字的新图层叫什么 */
  nameOf(type: string): string;
  copySuffix: string;
  ease: EaseEval;
  /** 客户端给的占位换回本机引用；schema 决定哪些位置是引用 */
  refs: LocalRefs;
  updateLayer(doc: AnimationDoc, layer: string, fields: Readonly<Record<string, unknown>>): AnimationDoc | null;
}

const CLIP_ERRORS: Record<ClipError, [path: string, message: string]> = {
  layer: ['id', 'only player, entity and model layers can use clips'],
  locked: ['id', 'the layer or one of its bones is locked'],
  clip: ['clip', 'unknown clip; use a built-in one or an id from clips in the document'],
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
  gait: ['id', 'planting feet needs action walk or run with a speed above 0'],
  still: ['id', 'the character does not move in this range, so there are no steps to plant. Keyframe x, z or progress first'],
  tooMany: ['id', 'this would need more keyframes or layers than allowed; use a shorter range'],
};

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
        const placed = placeClip(doc, op.id, clip, rest, opts.ease);
        if ('error' in placed) return fail([CLIP_ERRORS[placed.error][0]], CLIP_ERRORS[placed.error][1]);
        ids.push(...placed.added);
        next = placed.doc;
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
        const set = op.op === 'plantFeet' ? plantFeet(doc, op.id, op, opts.ease)
          : op.op === 'holdLimb' ? holdLimb(doc, op.id, op.limb, op.at, op.to, opts.ease)
            : layer.type === 'bone' ? setBoneAim(doc, op.id, op)
              : setLimb(doc, op.id, op.limb!, op, op.at ?? 0, opts.ease);
        if ('error' in set) return fail([LIMB_ERRORS[set.error][0]], LIMB_ERRORS[set.error][1]);
        ids.push(...set.added);
        if (op.op === 'setIk' && layer.type === 'bone' && op.on !== false && (op.create !== undefined || (!op.target && (!layer.ik || op.target === null)))) notes.push(`operations.${i}: the goal of "${op.id}" starts at the origin of its model layer, not at the end of the bone, because the shape of the model is not known here. ${op.create === undefined ? 'Set goalX, goalY and goalZ of this layer' : `Move layer "${set.added[0]!}"`} to where the end of the bone should be`);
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
      case 'update': {
        const schema = LayerSchema.options.find((o) => o.shape.type.value === layer.type) ?? LayerSchema;
        const input = opts.refs.restore(op.fields, schema, [...at, 'fields'].join('.'));
        if (input.issues.length > 0) return { ok: false, issues: input.issues };
        const { parent, props, ...fields } = input.value;
        for (const key of ['id', 'type']) if (key in fields) return fail(['fields', key], `${key} cannot be changed`);
        next = opts.updateLayer(doc, op.id, fields);
        const target = next?.layers.find((l) => l.id === op.id) as (Layer & Record<string, unknown>) | undefined;
        if (!next || !target) break;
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
