// 分层查看是编辑辅助视图。只给预览的那一份文档加 hidden，不能删除、重排或修改原图层：
// 选框用原下标，镜头、属性链接、脚本和共享随机序列都还要按原图层求值。
import { FX_DEFAULTS, hasParticles, isRainfall } from '../../../shared/animation/fx';
import { resolveShared } from '../../../shared/animation/resolve';
import { compositionCapacity, copyCount, isParamRef, isPartLayer, MAX_LIVE_COMPOSITIONS, offscreenLayers, timedCompositionPeak, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import type { PreviewOverride } from './proxyModels';

export const PROXY_GROUPS = ['structure', 'actors', 'model', 'fx', 'video', 'template', 'repeat', 'graphics'] as const;
export type ProxyGroup = (typeof PROXY_GROUPS)[number];
export type LayerProxy = { focus: readonly string[] } | { hide: readonly ProxyGroup[]; overrides?: ReadonlyMap<string, PreviewOverride> };

/** 分成互斥的组，带复制器的结构仍算结构。场景、组、灯、调整层等跟随主体。 */
export function groupOf(l: Layer, params: AnimationDoc['params']): ProxyGroup | null {
  switch (l.type) {
    case 'structure':
    case 'model':
    case 'template':
    case 'fx':
      return l.type;
    case 'player':
    case 'entity':
      return 'actors';
    case 'group':
    case 'null':
    case 'light':
    case 'adjust':
    case 'cell':
    case 'bone':
      return null;
    default:
      if (l.type === 'image') {
        const source = l.video;
        if (l.referenceOnly || (isParamRef(source) ? params.some((p) => p.key === source.$param && p.default) : source)) return 'video';
      }
      return l.repeat || (l.type === 'text' && l.chars) ? 'repeat' : 'graphics';
  }
}

/** 整段动画中允许显示的图层，暂不看时刻和透明度。已有的隐藏、独显照常生效。 */
export function enabledIds(doc: AnimationDoc): Set<string> {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const solos = new Set(doc.layers.filter((l) => l.solo && !isPartLayer(l.type) && !(l.type === 'image' && l.referenceOnly)).map((l) => l.id));
  const sources = new Set(doc.layers.flatMap((l) => l.matte ? [l.matte.source] : []));
  const enabled = new Set<string>();
  for (const l of doc.layers) {
    let allowed = !solos.size || sources.has(l.id) || (l.type === 'group' && !!l.composite) || l.type === 'adjust';
    for (let p: Layer | undefined = l; p; p = p.parent ? byId.get(p.parent) : undefined) {
      if (p.hidden) {
        allowed = false;
        break;
      }
      if (solos.has(p.id)) allowed = true;
    }
    if (allowed) enabled.add(l.id);
  }
  return enabled;
}

/** 选择是按下按钮时的快照。之后点空白、改选别的层，都不会改变这次隔离的范围。 */
function focusIds(doc: AnimationDoc, ids: readonly string[]): Set<string> {
  const enabled = enabledIds(doc);
  const chosen = new Set(ids);
  const children = new Map<string, string[]>();
  const users = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const l of doc.layers) {
    if (l.parent) add(children, l.parent, l.id);
    if (l.matte) add(users, l.matte.source, l.id);
    if (chosen.has(l.id) && isPartLayer(l.type) && l.parent) chosen.add(l.parent);
  }
  // 选中遮罩源也得留着用到它的主体，否则只有一张空画布。
  const queue = [...chosen];
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const id of queue) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (enabled.has(id)) out.add(id);
    queue.push(...(children.get(id) ?? []), ...(users.get(id) ?? []));
  }
  return out;
}

function filtered(doc: AnimationDoc, proxy: LayerProxy): AnimationDoc {
  const focus = 'focus' in proxy ? focusIds(doc, proxy.focus) : null;
  const hide = new Set('hide' in proxy ? proxy.hide : []);
  const overrides = 'hide' in proxy ? proxy.overrides : undefined;
  if (!focus && !hide.size && !overrides?.size) return doc;
  const keep = new Set<string>();
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  function removed(l: Layer): boolean {
    for (let p: Layer | undefined = l; p; p = p.parent ? byId.get(p.parent) : undefined) {
      const group = groupOf(p, doc.params);
      const selected = overrides?.get(p.id);
      if (selected ? selected.quality === 'hidden' : group && hide.has(group)) return true;
    }
    return false;
  }
  // 保留完整的父链和遮罩链。被保留的角色、模型和结构仍用全部的骨骼与方块格。
  function retain(id: string) {
    const l = byId.get(id);
    if (!l || keep.has(id)) return;
    keep.add(id);
    if (l.parent) retain(l.parent);
    if (l.matte) retain(l.matte.source);
    if (l.type === 'fx') {
      if (l.start && l.startPart) retain(l.start);
      if (l.target && l.targetPart) retain(l.target);
    }
  }
  for (const l of doc.layers) {
    const group = groupOf(l, doc.params);
    if (focus ? focus.has(l.id) && (group || l.type === 'group') : group && !l.hidden && !removed(l)) retain(l.id);
  }
  // 没有可隔离的主体（例如选中了灯或刚删除了主体）就维持普通预览。
  if (focus && !doc.layers.some((l) => keep.has(l.id) && groupOf(l, doc.params))) return doc;
  let changed = false;
  const layers = doc.layers.map((l) => {
    if (l.hidden || keep.has(l.id)) return l;
    const group = groupOf(l, doc.params);
    if (focus ? !group && !(l.type === 'group' && l.composite) : !group || !removed(l)) return l;
    changed = true;
    return { ...l, hidden: true };
  });
  return changed ? { ...doc, layers } : doc;
}

// 一次拖动的同一份文档会依次交给状态检查、选框和预览，复用同一份视图。
const views = new WeakMap<AnimationDoc, { proxy: LayerProxy; result: AnimationDoc }>();
export function proxyDoc(doc: AnimationDoc, proxy: LayerProxy | null): AnimationDoc {
  if (!proxy) return doc;
  const cached = views.get(doc);
  if (cached?.proxy === proxy) return cached.result;
  const result = filtered(doc, proxy);
  views.set(doc, { proxy, result });
  return result;
}

/** 开着面板才统计。这里统计图层定义的规模，不能据此推断 GPU 用时或显存。 */
export function sceneLoad(doc: AnimationDoc, output: { width: number; height: number }) {
  const enabled = enabledIds(doc);
  const groups = new Map<ProxyGroup, number>();
  const structures = new Map<string, number>();
  const layers = resolveShared(doc).layers;
  const offscreen = offscreenLayers(layers);
  let drawings = 0;
  let copies = 0;
  let particles = 0;
  for (const l of layers) {
    if (!enabled.has(l.id)) {
      offscreen.delete(l.id);
      continue;
    }
    if (l.type === 'group') particles += l.look?.motes?.count ?? 0;
    const group = groupOf(l, doc.params);
    if (!group) continue;
    groups.set(group, (groups.get(group) ?? 0) + 1);
    drawings++;
    const n = l.repeat ? copyCount(l.repeat) : 1;
    if (l.repeat) copies += n;
    if (l.type === 'text' && l.chars) copies += Math.min(256, Array.from(l.text).filter((c) => c.trim()).length);
    if (l.type === 'fx' && (hasParticles(l.kind) || isRainfall(l.kind))) {
      particles += l.count ?? FX_DEFAULTS[l.kind].count;
      if (l.kind === 'rain') particles += l.splash ?? FX_DEFAULTS.rain.splash;
    }
    if (l.type === 'structure' && l.structure) structures.set(l.structure, (structures.get(l.structure) ?? 0) + n);
  }
  // 小画布即使像素预算有富余，也不能超过文档允许的同屏合成数量。
  const capacity = Math.min(MAX_LIVE_COMPOSITIONS, compositionCapacity(output));
  return { groups, structures, drawings, copies, particles, compositions: timedCompositionPeak(layers, offscreen), capacity };
}
