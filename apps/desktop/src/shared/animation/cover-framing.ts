// 封面里的图片槽就是普通 image 图层。换图时等比铺满；分屏用图层自己的局部矩形遮罩，保存和导出不需要识别槽。
import { stageSize } from './stage-geometry';
import type { AnimationDoc, Layer } from './schema';

export type Picture = Extract<Layer, { type: 'image' }>;
export interface FrameSize { width: number; height: number }
export interface Crop { zoom: number; x: number; y: number }
export const CENTER_CROP: Crop = { zoom: 1, x: 0, y: 0 };
export type Slot = 'full' | 'left' | 'right';

export const isBackground = (layer: Layer): layer is Picture & { id: 'background' | 'background-b' } => layer.type === 'image' && (layer.id === 'background' || layer.id === 'background-b');

export function backgroundSlot(id: string, doc: AnimationDoc): Slot {
  if (id === 'background-b') return 'right';
  return doc.layers.some((l) => l.type === 'image' && l.id === 'background-b') ? 'left' : 'full';
}

function box(output: FrameSize, slot: Slot, source: FrameSize, zoom: number) {
  const stage = stageSize(output);
  const width = slot === 'full' ? stage.width : stage.width / 2;
  const height = stage.height;
  const center = slot === 'full' ? 0 : (slot === 'left' ? -1 : 1) * width / 2;
  const scale = Math.max(width / source.width, height / source.height) * zoom;
  return { width, height, center, scale, x: Math.max(0, (source.width * scale - width) / 2), y: Math.max(0, (source.height * scale - height) / 2) };
}

/** 取景的 X、Y 用能平移的距离的百分比，绝对值 100 时刚好贴边。 */
export function frameImage(output: FrameSize, slot: Slot, source: FrameSize, crop: Crop = CENTER_CROP) {
  const b = box(output, slot, source, crop.zoom);
  const x = b.x * crop.x / 100;
  const y = b.y * crop.y / 100;
  const props = { x: b.center + x, y, scale: b.scale };
  if (slot === 'full') return { props };
  const w = source.width * b.scale, h = source.height * b.scale;
  // 遮罩比画面高一截，上下边缘不出现抗锯齿产生的透明细线。中间的缝由分隔线盖住。
  return { props, mask: { shape: 'rect' as const, width: Math.max(1, 100 * b.width / w), height: 200, x: -100 * x / w, y: -100 * y / h, feather: 0, invert: false } };
}

export function cropOf(output: FrameSize, slot: Slot, layer: Picture): Crop | null {
  if (typeof layer.width !== 'number' || typeof layer.height !== 'number' || layer.parent || layer.path) return null;
  const { x = 0, y = 0, scale = 1 } = layer.props;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof scale !== 'number' || layer.links?.x || layer.links?.y || layer.links?.scale) return null;
  const source = { width: layer.width, height: layer.height };
  const zoom = scale / box(output, slot, source, 1).scale;
  const b = box(output, slot, source, zoom);
  const pan = (v: number, limit: number) => limit > 0.001 ? Math.round(v * 100 / limit) : 0;
  return { zoom, x: pan(x - b.center, b.x), y: pan(y, b.y) };
}

/** 只改图片和取景，手调的明暗、透明度、旋转和其他轨道都保留。 */
export function setPicture(layer: Picture, output: FrameSize, slot: Slot, image: string, size: FrameSize): void {
  const fit = frameImage(output, slot, size);
  Object.assign(layer, size, { image });
  Object.assign(layer.props, fit.props);
  if (fit.mask) layer.mask = fit.mask;
}
