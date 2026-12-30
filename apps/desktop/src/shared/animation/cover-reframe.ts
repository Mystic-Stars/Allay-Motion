// 换画幅不重建用户的图层。参考内置构图在两种尺寸下的初始值，只迁移站位和未改过的尺寸。
// 动画、脚本、链接、锁定图层优先保留原来的控制。尺寸校对和另存版本都走这条路径。
import { backgroundSlot, cropOf, frameImage, isBackground, type FrameSize } from './cover-framing';
import { CoverLayoutIdSchema, layoutDoc } from './cover-layouts';
import { activeCoverDoc } from './cover-versions';
import { AnimationDocSchema, type AnimationDoc, type Layer } from './schema';
import { cloneJson, sameJson } from './share';
import { stageSize } from './stage-geometry';

export function sameAspect(a: FrameSize, b: FrameSize): boolean {
  return a.width * b.height === b.width * a.height;
}

function referenceLayers(doc: AnimationDoc, size: FrameSize): Map<string, Layer> {
  const source = (layout?: { id: string; vanilla: boolean }) => {
    const id = CoverLayoutIdSchema.safeParse(layout?.id);
    if (!layout || !id.success) return [];
    return layoutDoc(id.data, doc.name, size, () => '-', { vanilla: layout.vanilla }).layers;
  };
  const layers = source(doc.cover?.layout);
  const foreground = source(doc.cover?.foreground);
  if (foreground.length) {
    const start = layers.findIndex((l) => l.id === 'grade') + 1;
    const next = foreground.findIndex((l) => l.id === 'grade') + 1;
    layers.splice(start, layers.length, ...foreground.slice(next));
  }
  return new Map(layers.map((l) => [l.id, l]));
}

function transferSize(layer: Layer, old: Layer, next: Layer) {
  // 角色只改身高和站位，装备、皮肤和关节独立保留。布景方块等比缩放时网格间距要一起换。
  if ('size' in layer && 'size' in old && 'size' in next && typeof next.size === 'number' && layer.size === old.size) layer.size = next.size;
  if (layer.type === 'group' && old.type === 'group' && next.type === 'group' && layer.look && next.look?.fog && sameJson(layer.look.fog, old.look?.fog)) {
    layer.look.fog = next.look.fog;
  }
  if (layer.type === 'light' && old.type === 'light' && next.type === 'light' && layer.range === old.range && typeof next.range === 'number') layer.range = next.range;
  if (layer.repeat && next.repeat && sameJson(layer.repeat, old.repeat)) layer.repeat = next.repeat;
  if (layer.type === 'text' && old.type === 'text' && next.type === 'text' && layer.titleStyle && typeof next.titleStyle?.fit === 'number' && layer.titleStyle.fit === old.titleStyle?.fit) {
    layer.titleStyle.fit = next.titleStyle.fit;
  }
  if ('width' in layer && 'width' in old && 'width' in next) {
    for (const key of ['width', 'height'] as const) {
      const value = next[key];
      if (typeof value === 'number' && layer[key] === old[key]) layer[key] = value;
    }
  }
}

const fit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** 输入和返回值都是独立版本。当前版不会附带其余版本，批量换幅不会把内存开销乘上版本数。 */
export function reframeCover(doc: AnimationDoc, from: FrameSize, to: FrameSize): AnimationDoc {
  const single = activeCoverDoc(doc);
  if (!single.cover || single.script?.code.trim() || sameAspect(from, to)) return single;
  const before = stageSize(from);
  const after = stageSize(to);
  const ratio = { x: after.width / before.width, y: after.height / before.height };
  const original = referenceLayers(single, from);
  const target = referenceLayers(single, to);
  const draft = cloneJson(single);
  const locked = new Set(draft.layers.filter((l) => l.locked).map((l) => l.id));
  const parents = new Map(draft.layers.map((l) => [l.id, l.parent]));
  for (const layer of draft.layers) {
    let parent = layer.parent;
    while (parent && !locked.has(parent)) parent = parents.get(parent);
    if (layer.locked || parent || layer.path || layer.attach) continue;
    if (isBackground(layer)) {
      const slot = backgroundSlot(layer.id, draft);
      const crop = cropOf(from, slot, layer);
      if (!crop || typeof layer.width !== 'number' || typeof layer.height !== 'number') continue;
      const frame = frameImage(to, slot, { width: layer.width, height: layer.height }, {
        zoom: Math.max(1, crop.zoom), x: fit(crop.x, -100, 100), y: fit(crop.y, -100, 100),
      });
      Object.assign(layer.props, frame.props);
      if (frame.mask) layer.mask = frame.mask;
      continue;
    }
    if (layer.type === 'rect' && layer.id === 'background' && !layer.parent) {
      if (typeof layer.width === 'number' && layer.width >= Math.floor(before.width)) layer.width = Math.min(8000, Math.ceil(after.width));
      if (typeof layer.height === 'number' && layer.height >= Math.floor(before.height)) layer.height = Math.min(8000, Math.ceil(after.height));
      continue;
    }
    const old = original.get(layer.id), next = target.get(layer.id);
    const matched = old?.type === layer.type && next?.type === layer.type && old.parent === layer.parent && next.parent === layer.parent;
    // 只按百分比迁移舞台上的自由对象。子层使用父级坐标，不把整套模型的局部坐标拉伸。
    const stage = !layer.parent || /^cast(-\d+)*$/.test(layer.parent);
    for (const key of ['x', 'y'] as const) {
      const value = layer.props[key];
      if (layer.links?.[key] || typeof value !== 'number') continue;
      const a = old?.props[key], b = next?.props[key];
      if (matched && typeof a === 'number' && typeof b === 'number') {
        if (stage || a === value) layer.props[key] = b + (value - a) * ratio[key];
      } else if (stage) layer.props[key] = value * ratio[key];
    }
    if (matched) {
      for (const key of ['z', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'rotZ'] as const) {
        if (!layer.links?.[key] && layer.props[key] === old.props[key] && typeof next.props[key] === 'number') layer.props[key] = next.props[key];
      }
      transferSize(layer, old, next);
    } else if (layer.id === 'split' && layer.type === 'rect' && typeof layer.height === 'number' && typeof (layer.props.scaleY ?? 1) === 'number' && !layer.links?.scaleY) {
      layer.props.scaleY = after.height / layer.height;
    }
    if (stage && layer.type === 'text' && layer.titleStyle?.fit && !layer.links?.x && typeof (layer.props.x ?? 0) === 'number') {
      const x = typeof layer.props.x === 'number' ? Math.abs(layer.props.x) : 0;
      if (2 * x < after.width) layer.titleStyle.fit = fit(layer.titleStyle.fit, 1, Math.floor((after.width - 2 * x) * 0.96));
    }
  }
  return AnimationDocSchema.parse(draft);
}
