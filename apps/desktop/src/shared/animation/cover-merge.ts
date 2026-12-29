// 套用封面构图（docs/cover-maker.md）。按图层 id 和类型识别背景，用户改过的名称不影响判断。
import { descendants, remapLinks, uniqueLayerId } from './layers';
import { uniqueParamKey } from './params';
import { sceneOf } from './scene3d';
import { AnimationDocSchema, isParamRef, type AnimationDoc, type ParamRef } from './schema';
import { sameJson } from './share';

export type CoverPlacement = 'replace' | 'keep' | 'overlay';

function backgroundRoots(doc: AnimationDoc): AnimationDoc['layers'] {
  const roots = doc.layers.filter((l) =>
    ((l.id === 'background' || l.id === 'background-b') && (l.type === 'image' || l.type === 'rect')) ||
    ((l.id === 'environment' || l.id === 'environment-b') && l.type === 'group' && l.scene3d));
  // 从动画截帧或手工搭的封面，认最底下的一张图或一个场景。空画布上叠加的演员和装饰仍是前景。
  if (!roots.length) {
    const first = doc.layers.find((l) => !l.parent);
    if (first?.type === 'image' && first.image && (isParamRef(first.image) || !first.image.startsWith('cover:art/'))) roots.push(first);
    if (first?.type === 'group' && first.scene3d && !/^cast(-\d+)*$/.test(first.id)) roots.push(first);
  }
  return roots;
}

export function hasCoverBackground(doc: AnimationDoc): boolean {
  return backgroundRoots(doc).length > 0;
}

function backgroundIds(doc: AnimationDoc): Set<string> {
  const roots = backgroundRoots(doc);
  const ids = new Set(roots.map((l) => l.id));
  if (!ids.size) return ids;
  const split = ids.has('background-b') || ids.has('environment-b');
  for (const root of roots) if (root.type === 'group') for (const child of descendants(doc, root.id)) ids.add(child);
  for (const l of doc.layers) {
    if ((l.id === 'grade' && l.type === 'adjust') || (split && l.id === 'split' && l.type === 'rect')) ids.add(l.id);
  }
  return ids;
}

export type CoverPart = 'all' | 'foreground' | 'background' | 'players';

/** 只处理送往导出 Worker 的副本。保留遮罩与轨道引用、层级和点光源坐标系。 */
export function coverPart(doc: AnimationDoc, part: CoverPart): AnimationDoc {
  if (!doc.cover || part === 'all') return doc;
  const background = backgroundIds(doc);
  const keep = new Set<string>();
  if (part === 'players') {
    const parents = new Map(doc.layers.map((layer) => [layer.id, layer.parent]));
    const branch = (root: string) => {
      let id: string | undefined = root;
      while (id && !keep.has(id)) {
        keep.add(id);
        id = parents.get(id);
      }
    };
    for (const l of doc.layers) if (l.type === 'player' && !l.hidden) branch(l.id);
    // 空的布景也能画出天空和微粒。只保留玩家所在场景里的灯光。
    for (const l of doc.layers) {
      if (l.type !== 'light') continue;
      const scene = sceneOf(doc, l.id);
      if (scene && keep.has(scene)) branch(l.id);
    }
  } else {
    for (const layer of doc.layers) if (background.has(layer.id) === (part === 'background')) keep.add(layer.id);
  }
  return { ...doc, layers: doc.layers.map((l) => {
    if (!keep.has(l.id)) return { ...l, hidden: true };
    if (part === 'players' && l.type === 'group' && l.look && (l.look.sky || l.look.motes)) {
      const look = { ...l.look };
      delete look.sky;
      delete look.motes;
      return { ...l, look };
    }
    return l;
  }) };
}

/** 只在有可分离的内容时提供对应选项。独显图层和脚本由原工程自己控制可见性。 */
export function coverParts(doc?: AnimationDoc): CoverPart[] {
  const options: CoverPart[] = ['all'];
  if (!doc?.cover || doc.script?.code.trim() || doc.layers.some((l) => l.solo)) return options;
  const background = backgroundIds(doc);
  const hidden = new Set<string>();
  let hasScene = false, hasFront = false, hasPlayer = false;
  for (const l of doc.layers) {
    if (l.hidden || (l.parent && hidden.has(l.parent))) {
      hidden.add(l.id);
      continue;
    }
    if (l.type === 'light' || l.type === 'adjust' || l.type === 'group') continue;
    if (background.has(l.id)) hasScene = true;
    else hasFront = true;
    if (l.type === 'player') hasPlayer = true;
  }
  if (hasScene && hasFront) options.push('foreground', 'background');
  if (hasPlayer) options.push('players');
  return options;
}

/** 只改从模板解析出的副本。先为所有重名层分配 id，再一起改父级、遮罩、属性链接和各类目标。 */
function remapForeground(base: AnimationDoc, foreground: AnimationDoc): void {
  const occupied = new Set(base.layers.map((l) => l.id));
  const taken = new Set(foreground.layers.map((l) => l.id));
  const ids = new Map<string, string>();
  for (const { id } of foreground.layers) {
    if (!occupied.has(id)) continue;
    const copy = uniqueLayerId(base, id.replace(/-\d+$/, ''), taken);
    taken.add(copy);
    ids.set(id, copy);
  }
  for (const l of foreground.layers) {
    l.id = ids.get(l.id) ?? l.id;
    if (l.parent) l.parent = ids.get(l.parent) ?? l.parent;
    if (l.matte) l.matte.source = ids.get(l.matte.source) ?? l.matte.source;
    remapLinks(l, ids);
  }
}

function paramRefs(data: unknown): ParamRef[] {
  const refs: ParamRef[] = [];
  const collect = (value: unknown) => {
    if (isParamRef(value)) refs.push(value);
    else if (typeof value === 'object' && value) Object.values(value).forEach(collect);
  };
  collect(data);
  return refs;
}

/** 只带入前景用到的参数。同名参数分别可调，保留原文档的全部参数及其绑定。 */
function mergedParams(current: AnimationDoc, base: AnimationDoc, foreground: AnimationDoc): AnimationDoc['params'] {
  if (!foreground.params.length) return base.params;
  const refs = paramRefs(foreground.layers);
  // 反复套用同一前景，复用上次的键。只允许复用原来仅在被替换层中使用、定义完全相同的参数。
  const free = new Set(base === current ? [] : paramRefs(current.layers).map((ref) => ref.$param));
  if (free.size) for (const ref of paramRefs([base.layers, base.duration, base.sounds])) free.delete(ref.$param);
  const params = [...base.params];
  const keys = new Map<string, string>();
  for (const p of foreground.params) {
    if (!refs.some((ref) => ref.$param === p.key)) continue;
    const reserved = params.filter((old) => !free.has(old.key) || !sameJson({ ...old, key: p.key }, p));
    const key = reserved.some((old) => old.key === p.key)
      ? uniqueParamKey({ ...base, params: [...reserved, ...foreground.params] }, p.key.slice(0, 62))
      : p.key;
    keys.set(p.key, key);
    if (!free.delete(key)) params.push({ ...p, key });
  }
  for (const ref of refs) {
    const key = keys.get(ref.$param);
    if (!key) throw new Error('Missing foreground parameter');
    ref.$param = key;
  }
  return params;
}

/** 整张替换只换当前稿。另两种方式沿用原文档的时刻、镜头等设置，前景按模板绘制顺序放在最后。 */
export function mergeCover(current: AnimationDoc, incoming: AnimationDoc, mode: CoverPlacement): AnimationDoc {
  if (mode === 'replace') {
    const { label, versions } = current.cover ?? {};
    const cover = incoming.cover && { ...incoming.cover, ...(label && { label }), ...(versions && { versions }) };
    const next = AnimationDocSchema.parse({ ...incoming, name: current.name, cover });
    return sameJson(next, current) ? current : next;
  }
  const excluded = backgroundIds(incoming);
  const layers = incoming.layers.filter((l) => !excluded.has(l.id));
  if (!layers.length) return current;
  // 两边先分别校验，防止已删除的目标恰巧与另一边的图层同名，合并后链接悄悄指错对象。
  const foreground = AnimationDocSchema.parse({ ...incoming, camera: { type: 'ortho' }, layers });
  let base = current;
  if (mode === 'keep') {
    const kept = backgroundIds(current);
    if (!kept.size) throw new Error('No cover background');
    base = AnimationDocSchema.parse({ ...current, layers: current.layers.filter((l) => kept.has(l.id)) });
    if (base.cover) {
      const layout = incoming.cover?.foreground ?? incoming.cover?.layout;
      if (layout && !sameJson(layout, base.cover.layout)) base.cover.foreground = layout;
      else delete base.cover.foreground;
    }
  }
  remapForeground(base, foreground);
  const params = mergedParams(current, base, foreground);
  const next = AnimationDocSchema.parse({ ...base, params, layers: [...base.layers, ...foreground.layers] });
  if (sameJson(next, current)) return current;
  // 脚本可以动态拼出图层 id，无法像属性链接那样安全地改写。叠加时原图层及其脚本都不变。
  if (incoming.script?.code.trim() || (base.layers.length !== current.layers.length && current.script?.code.trim())) {
    throw new Error('Cannot safely reassign scripted layers');
  }
  return next;
}
