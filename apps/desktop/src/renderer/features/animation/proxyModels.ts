// 交互预览用的三维占位。配置随编辑器视图存放，只有发往预览 Worker 的临时参数带几何描述。
import type { ContentBounds } from '@allay/template-sdk';
import { roleSize } from '../../../shared/animation/roles';
import { isParamRef, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { enabledIds, groupOf, proxyDoc, type LayerProxy, type ProxyGroup } from './layerProxy';

export type PreviewQuality = 'original' | 'box' | 'hidden';
type Bounds = readonly [number, number, number, number, number, number];
export type PreviewOverride = { type: Layer['type']; quality: 'hidden' | 'original' }
  | { type: Layer['type']; quality: 'box'; source: string; bounds: Bounds; fallback: boolean };

/** 单格、骨骼和形变不在代理里画。挂接别的物体或绳子的宿主仍要提供真实部位，不能换。 */
function hosts(doc: AnimationDoc): Set<string> {
  const needed = new Set<string>();
  for (const l of doc.layers) {
    if (l.attach && l.parent) needed.add(l.parent);
    if (l.type !== 'fx') continue;
    if (l.startPart && l.start) needed.add(l.start);
    if (l.targetPart && l.target) needed.add(l.target);
  }
  return needed;
}

/** 替换素材后不能沿用旧包围盒。图层本身的 size、姿态和世界变换则交给原运行时。 */
function sourceOf(l: Layer, doc: AnimationDoc): string | null {
  if (l.type === 'model') return l.model || null;
  if (l.type === 'structure') {
    const ref = l.structure;
    const id = isParamRef(ref) ? doc.params.find((p) => p.key === ref.$param)?.default : ref;
    return typeof id === 'string' && id ? id : null;
  }
  if (l.type === 'player') return l.type;
  return l.type === 'entity' ? JSON.stringify([l.entity, l.variant, l.baby]) : null;
}

function boxOf(l: Layer, source: string, measured: ContentBounds): PreviewOverride {
  const base = { quality: 'box' as const, type: l.type, source };
  if (l.type === 'player' || l.type === 'entity') {
    const size = roleSize(l);
    const [w, h, d] = [Math.max(1 / 64, size[0]), Math.max(1 / 64, size[1]), Math.max(1 / 64, size[2])] as const;
    return { ...base, bounds: [-w / 2, -h / 2, -d / 2, w / 2, h / 2, d / 2], fallback: false };
  }
  const m = measured[l.id];
  if (m && [...m.min, ...m.max].every((v) => Number.isFinite(v) && Math.abs(v) <= 100_000)) {
    const [x, y, z] = m.min;
    const [a, b, c] = m.max;
    // 平面模型也给一点厚度，侧视时仍有可选中的面积。
    if (a >= x && b >= y && c >= z) return { ...base, bounds: [x, y, z, Math.max(x + 1 / 64, a), Math.max(y + 1 / 64, b), Math.max(z + 1 / 64, c)], fallback: false };
  }
  return { ...base, bounds: [-0.5, 0, -0.5, 0.5, 1, 0.5], fallback: true };
}

export function qualityOf(doc: AnimationDoc, proxy: LayerProxy | null, l: Layer): PreviewQuality {
  if (!proxy || 'focus' in proxy) return 'original';
  const group = groupOf(l, doc.params);
  return proxy.overrides?.get(l.id)?.quality ?? (group && proxy.hide.includes(group) ? 'hidden' : 'original');
}

export function previewRows(doc: AnimationDoc, proxy: LayerProxy | null) {
  const locked = hosts(doc);
  const enabled = enabledIds(doc);
  return doc.layers.flatMap((l) => {
    const group = groupOf(l, doc.params);
    if (!group || !enabled.has(l.id)) return [];
    return [{ id: l.id, group, canProxy: !locked.has(l.id) && !!sourceOf(l, doc), quality: qualityOf(doc, proxy, l) }];
  });
}

/** 类别按钮改变该类全部图层；“所选”只覆盖点下时选中的图层，允许同类主体保留原件、背景使用代理。 */
export function setPreviewQuality(doc: AnimationDoc, proxy: LayerProxy | null, target: ProxyGroup | readonly string[], quality: PreviewQuality, measured: ContentBounds): LayerProxy | null {
  const prior = proxy && 'hide' in proxy ? proxy : null;
  const hide = new Set(prior?.hide);
  const overrides = new Map(prior?.overrides);
  const needed = hosts(doc);
  const enabled = enabledIds(doc);
  const selected = typeof target === 'string' ? null : new Set(target);
  if (typeof target === 'string') {
    if (quality === 'hidden') hide.add(target);
    else hide.delete(target);
  }
  for (const l of doc.layers) {
    const group = groupOf(l, doc.params);
    if (!group || (selected ? !selected.has(l.id) : group !== target)) continue;
    if (quality === 'box') {
      const source = sourceOf(l, doc);
      if (!source || !enabled.has(l.id) || needed.has(l.id)) {
        if (!selected) overrides.delete(l.id);
        continue;
      }
      const old = overrides.get(l.id);
      if (old?.quality !== 'box' || old.source !== source) overrides.set(l.id, boxOf(l, source, measured));
    } else if ((quality === 'hidden') === hide.has(group)) overrides.delete(l.id);
    else if (enabled.has(l.id)) overrides.set(l.id, { quality, type: l.type });
  }
  const state = { hide: [...hide], overrides };
  return validateProxy(doc, state);
}

/** 工程变化时只撤下失效的选项。删除、换型、换模型或新挂上物体，其他图层的代理仍然有效。 */
export function validateProxy(doc: AnimationDoc, proxy: LayerProxy): LayerProxy | null {
  if ('focus' in proxy || !proxy.overrides?.size) return proxyDoc(doc, proxy) === doc ? null : proxy;
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const needed = hosts(doc);
  const entries = new Map(proxy.overrides);
  let boxes = 0;
  for (const [id, entry] of entries) {
    const l = byId.get(id);
    if (!l || l.type !== entry.type || (entry.quality === 'box' && (needed.has(id) || sourceOf(l, doc) !== entry.source))) entries.delete(id);
    else if (entry.quality === 'box') boxes++;
  }
  const next = entries.size === proxy.overrides.size ? proxy : { ...proxy, overrides: entries };
  return boxes || proxyDoc(doc, next) !== doc ? next : null;
}

/** 仅供交互预览调用。编辑、保存和其他取帧使用的普通文档上从不写 editorProxyBox。 */
export function proxyPreviewDoc(doc: AnimationDoc, proxy: LayerProxy | null): AnimationDoc {
  if (!proxy || !('hide' in proxy) || !proxy.overrides?.size) return doc;
  const entries = proxy.overrides;
  const needed = hosts(doc);
  let changed = false;
  const layers = doc.layers.map((l) => {
    const entry = entries.get(l.id);
    if (entry?.quality !== 'box' || l.hidden || entry.type !== l.type || entry.source !== sourceOf(l, doc) || needed.has(l.id)) return l;
    changed = true;
    return { ...l, editorProxyBox: entry.bounds };
  });
  return changed ? { ...doc, layers } : doc;
}
