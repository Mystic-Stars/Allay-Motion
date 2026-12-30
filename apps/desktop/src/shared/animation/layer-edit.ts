// 多选图层的一次编辑只提交一份文档。区间沿用 [from, to)，不把关键帧截断或平移。
import { type EaseEval, keyIndexAt } from './edit';
import { remapLinks, descendants, uniqueLayerId } from './layers';
import { cameraTargets } from './scene3d';
import { writeNumericTrack } from './params';
import { docDuration, resolveDoc, timeShifts } from './resolve';
import { isKeyed, isParamRef, MAX_LAYERS, type AnimationDoc, type Layer } from './schema';
import { parentPoint, corners, layerFrames, stageSize, type MeasuredBounds } from './stage-geometry';

export const ALIGNMENTS = ['left', 'centerX', 'right', 'top', 'centerY', 'bottom', 'distributeX', 'distributeY'] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

export type LayerEditError = 'interval' | 'limit' | 'copies' | 'selection' | 'cameraTarget' | 'projection' | 'bound' | 'linked' | 'matteSource';
type LayerEdit = { doc: AnimationDoc; ids: string[] } | { error: LayerEditError };

export function selectedRoots(doc: AnimationDoc, ids: readonly string[]): Layer[] {
  const selected = new Set(ids);
  const children = new Set<string>();
  for (const l of doc.layers) {
    if (l.locked) selected.delete(l.id);
    else if (selected.has(l.id)) for (const id of descendants(doc, l.id)) children.add(id);
  }
  return doc.layers.filter((l) => selected.has(l.id) && !children.has(l.id));
}

export function trimLayers(doc: AnimationDoc, ids: readonly string[], side: 'from' | 'to', t: number, duration = docDuration(doc)): LayerEdit {
  const next = structuredClone(doc);
  const layers = next.layers.filter((l) => ids.includes(l.id) && !l.locked);
  if (!layers.length) return { error: 'selection' };
  for (const l of layers) {
    l[side] = t;
    if (t < 0 || t > duration || (l.from ?? 0) >= Math.min(duration, l.to ?? duration)) return { error: 'interval' };
  }
  return { doc: next, ids: layers.map((l) => l.id) };
}

export function splitLayers(doc: AnimationDoc, ids: readonly string[], t: number, suffix: string, duration = docDuration(doc)): LayerEdit {
  const roots = selectedRoots(doc, ids);
  if (!roots.length) return { error: 'selection' };
  const copies = new Map<string, string>();
  const taken = new Set<string>();
  for (const l of roots) {
    if (!(t > (l.from ?? 0) && t < Math.min(l.to ?? duration, duration))) return { error: 'interval' };
    for (const id of [l.id, ...descendants(doc, l.id)]) {
      const copy = uniqueLayerId(doc, id.replace(/-\d+$/, ''), taken);
      copies.set(id, copy);
      taken.add(copy);
    }
  }
  // 遮罩源只拆一半会改变未拆分目标的画面。必须将所有引用者一起拆开。
  if (doc.layers.some((l) => l.matte && copies.has(l.matte.source) && !copies.has(l.id))) return { error: 'matteSource' };
  if (doc.layers.length + copies.size > MAX_LAYERS) return { error: 'limit' };
  const next = structuredClone(doc);
  const layers: Layer[] = [];
  for (const l of next.layers) {
    layers.push(l);
    const id = copies.get(l.id);
    if (!id) continue;
    // 随机种子含 id，错峰的可见区间还按每份的局部时间计算。不能保证无损就整次拒绝。
    if (l.repeat || (l.type === 'text' && l.chars)) return { error: 'copies' };
    const copy = structuredClone(l);
    copy.id = id;
    remapLinks(copy, copies);
    if (copy.matte) copy.matte.source = copies.get(copy.matte.source) ?? copy.matte.source;
    if (l.parent) copy.parent = copies.get(l.parent) ?? l.parent;
    if (roots.some((root) => root.id === l.id)) {
      if (l.type === 'template' && copy.type === 'template') {
        const [a, b] = l.sourceRange ?? [0, 1];
        const from = l.from ?? 0;
        const cut = a + (b - a) * ((t - from) / ((l.to ?? duration) - from));
        l.sourceRange = [a, cut];
        copy.sourceRange = [cut, b];
      }
      l.to = t;
      copy.from = t;
      copy.name = l.name.slice(0, 60 - suffix.length) + suffix;
    }
    // 各自紧邻原层，即使同一组的子层与其他层交错，绘制顺序也不变。
    layers.push(copy);
  }
  next.layers = layers;
  return { doc: next, ids: roots.map((l) => copies.get(l.id)!) };
}

/** 单层对画布，多层对选框合围的边界。和舞台拖动一样，在当前帧修改局部坐标。 */
export function alignLayers(doc: AnimationDoc, ids: readonly string[], alignment: Alignment, t: number, output: { width: number; height: number }, ease: EaseEval, stageTime?: { raw: AnimationDoc; outer: number; measured?: MeasuredBounds }, record?: { inside: string | null }): LayerEdit {
  const shifts = record && timeShifts(doc, record.inside);
  const stage = stageSize(output);
  const frames = layerFrames(resolveDoc(stageTime?.raw ?? doc), stageTime?.outer ?? t, ease, stage.height, !!stageTime, stageTime?.measured);
  const distribute = alignment === 'distributeX' || alignment === 'distributeY';
  const horizontal = alignment === 'distributeX' || alignment === 'left' || alignment === 'centerX' || alignment === 'right';
  const boxes = selectedRoots(doc, ids).map((layer) => {
    const frame = frames.find((f) => f.id === layer.id)!;
    const group = new Set([layer.id, ...descendants(doc, layer.id)]);
    const members = frames.filter((f) => f.visible && group.has(f.id) && doc.layers[f.index]!.type !== 'group');
    const points = members.flatMap(corners);
    const coords = points.map((p) => horizontal ? p.x : p.y);
    return { frame, group, members, min: Math.min(...coords), max: Math.max(...coords) };
  });
  if (!boxes.length || boxes.some(({ frame, min }) => !Number.isFinite(min) || Math.hypot(frame.parent.a, frame.parent.b) < 1e-9)) return { error: 'selection' };
  const edge = (min: number, max: number) => {
    if (alignment === 'left' || alignment === 'bottom') return min;
    if (alignment === 'right' || alignment === 'top') return max;
    return (min + max) / 2;
  };
  const half = (horizontal ? stage.width : stage.height) / 2;
  const target = ids.length === 1 ? edge(-half, half) : edge(Math.min(...boxes.map((b) => b.min)), Math.max(...boxes.map((b) => b.max)));
  // 按投影后的包围盒中心等距分布。首尾两层固定，父子同选时只移动根层。
  const center = (box: (typeof boxes)[number]) => (box.min + box.max) / 2;
  if (distribute) {
    if (boxes.length < 3) return { error: 'selection' };
    boxes.sort((a, b) => center(a) - center(b));
  }
  const first = center(boxes[0]!);
  const distance = center(boxes.at(-1)!) - first;
  const next = structuredClone(doc);
  for (const [i, { frame, min, max, members, group }] of boxes.entries()) {
    const position = distribute ? first + (i / (boxes.length - 1)) * distance : target;
    let delta = position - edge(min, max);
    if (Math.abs(delta) < 1e-6) continue;
    // 移动跟踪目标也会改变镜头，不能在固定投影下求解。
    if (cameraTargets(stageTime?.raw ?? doc, stageTime?.outer ?? t, docDuration(doc)).some((aim) => group.has(aim))) return { error: 'cameraTarget' };
    const layer = next.layers[frame.index]!;
    const offsets = { x: 0, y: 0 };
    // 倾斜镜头下平移还会改变深度和投影尺寸。用实际四角的残差修正位移，不能收敛就整次拒绝。
    for (let step = 0; step < 12; step++) {
      const point = parentPoint(frame, frame.screen.e + (horizontal ? delta : 0), frame.screen.f + (horizontal ? 0 : delta));
      if (!point) return { error: 'projection' };
      offsets.x = point.x - frame.offset.x - frame.onPath.x;
      offsets.y = point.y - frame.offset.y - frame.onPath.y;
      if (!frame.movement) break;
      const shift = frame.movement.translation(offsets.x, offsets.y);
      const coords = members.flatMap((f) => {
        // 结构的外框是八个角投影出来的：挪动不大，跟着原点平移
        if (f.outline) {
          const [a, b] = [f.plane!.project(0, 0), f.plane!.project(0, 0, shift)];
          return horizontal ? [f.outline.x0 + b.x - a.x, f.outline.x1 + b.x - a.x] : [f.outline.y0 + b.y - a.y, f.outline.y1 + b.y - a.y];
        }
        return [f.midX - f.halfW, f.midX + f.halfW].flatMap((x) => [f.midY - f.halfH, f.midY + f.halfH].map((y) => {
        const corner = f.plane!.project(x, y, shift);
        return horizontal ? corner.x : corner.y;
      }));
      });
      const error = position - edge(Math.min(...coords), Math.max(...coords));
      if (Math.abs(error) < 0.001) break;
      if (step === 11 || !Number.isFinite(error)) return { error: 'projection' };
      delta += error;
    }
    for (const p of ['x', 'y'] as const) {
      if (Math.abs(offsets[p]) < 1e-6) continue;
      if (layer.links?.[p]) return { error: 'linked' };
      const track = layer.props[p];
      // 改共享参数会把未选中的图层也移走，不能为对齐而静默解除绑定。
      if (isParamRef(track) || (isKeyed(track) && isParamRef(track.keys[keyIndexAt(track, t)]?.v))) return { error: 'bound' };
      writeNumericTrack(layer, p, frame.offset[p] + offsets[p], t, shifts ? shifts.get(layer.id) ?? 0 : undefined);
    }
  }
  return { doc: next, ids: [...ids] };
}
