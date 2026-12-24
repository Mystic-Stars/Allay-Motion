// 一批图层修改（外部客户端的 edit_layers）：在文档的副本上依次做，任何一步不成立就整批不做，返回能定位的问题。
// 每一步都复用编辑器自己的纯函数，规则（删父级、复制子孙、切换生物清字段……）和界面一致。
import type { LayerOperation } from '../local-animation';
import { keyIndexAt, removeKey, setKeyEase, setTrackLoop, setValueAt } from './edit';
import { fieldIssues, type FieldIssue } from './issues';
import { duplicateLayers, moveLayer, removeLayer, uniqueLayerId } from './layers';
import type { LocalRefs } from './local-refs';
import { isKeyed, LayerSchema, type AnimationDoc, type Layer } from './schema';

export interface LayerEditOptions {
  /** 没给名字的新图层叫什么 */
  nameOf(type: string): string;
  copySuffix: string;
  /** 客户端给的占位换回本机引用；schema 决定哪些位置是引用 */
  refs: LocalRefs;
  updateLayer(doc: AnimationDoc, layer: string, fields: Readonly<Record<string, unknown>>): AnimationDoc | null;
}

export type LayerEdit = { ok: true; doc: AnimationDoc; ids: string[] } | { ok: false; issues: FieldIssue[] };

export function applyLayerOperations(source: AnimationDoc, operations: readonly LayerOperation[], opts: LayerEditOptions): LayerEdit {
  let doc = structuredClone(source);
  const ids: string[] = [];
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
  return { ok: true, doc, ids };
}
