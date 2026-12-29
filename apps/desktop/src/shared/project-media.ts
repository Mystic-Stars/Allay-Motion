// 工程内的可重链素材。只访问约定的字段，不能把形似编号的字幕、脚本或标记当成文件。
import { FILE_REF_RE, isAssetRef, isResourceId, isStructureId, USER_FONT_RE, USER_TEXTURE_RE, type ParamDef } from '@allay/template-sdk';
import { z } from 'zod';
import { isParamRef, layerImage, type AnimationDoc } from './animation/schema';
import { coverDocuments } from './animation/cover-versions';
import type { ProjectData } from './project';

export const MEDIA_KINDS = ['image', 'asset', 'skin', 'video', 'model', 'structure', 'sound', 'font', 'texture', 'shader', 'template'] as const;
export type ProjectMediaKind = (typeof MEDIA_KINDS)[number];
export interface ProjectMediaUse {
  label: string;
  key?: string;
  layerId?: string;
  soundId?: string;
  coverVersion?: string;
}
export interface ProjectMediaRef {
  kind: ProjectMediaKind;
  id: string;
  uses: ProjectMediaUse[];
  /** 仅供对照的影像不影响导出。与正式图层共用时算正式素材。 */
  previewOnly?: boolean;
}
export interface ProjectMediaItem extends ProjectMediaRef {
  name: string;
  /** 仅用于本机素材清单的来源提示，不能带出图片路径或会话标识。 */
  source?: string;
  status: 'ok' | 'missing' | 'changed' | 'unverified';
  /** 无权读取的外来图片可以按文件名匹配，但不能用工程里的路径直接读。 */
  needsPermission?: boolean;
  hash?: string;
  /** 本机库里另一个编号对应了原文件。只在用户确认后重连。 */
  matchedId?: string;
  currentHash?: string;
}

const hash = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().min(1).max(256);
const ref = z.string().refine((s) => FILE_REF_RE.test(s) && z.uuid().safeParse(s.slice(5)).success);
const refName = z.string().max(255).refine((v) => !/[\\/]/.test(v));
const ReplacementSchema = z.strictObject({ kind: z.enum(MEDIA_KINDS), id, nextId: id });
export type ProjectMediaReplacement = z.infer<typeof ReplacementSchema>;
export const ProjectMediaHintsSchema = z.array(z.strictObject({
  kind: z.enum(['model', 'sound']), id, hash, name: refName,
})).max(2048);
export type ProjectMediaHint = z.infer<typeof ProjectMediaHintsSchema>[number];

// 文件夹扫描只接受编号、内容摘要。文件名必须从主进程已有的图片引用取得。
export const MediaFolderTargetSchema = z.strictObject({
  kind: z.enum(['image', 'skin', 'video', 'model', 'structure', 'sound', 'font', 'texture']),
  id, hash: hash.optional(),
}).refine((t) => {
  switch (t.kind) {
    case 'image': return ref.safeParse(t.id).success;
    case 'structure': case 'font': return USER_FONT_RE.test(t.id);
    case 'sound': return /^allay_user:imported\.[a-z0-9_]{1,64}$/.test(t.id) && !!t.hash;
    case 'texture': return USER_TEXTURE_RE.test(t.id);
    case 'model': return hash.safeParse(t.id).success && !!t.hash;
    default: return hash.safeParse(t.id).success;
  }
});
export type MediaFolderTarget = z.infer<typeof MediaFolderTargetSchema>;
export const MediaFolderTargetsSchema = z.array(MediaFolderTargetSchema).min(1).max(2048);
export const MediaFolderResultSchema = z.union([
  z.strictObject({ canceled: z.literal(true) }),
  z.strictObject({ canceled: z.literal(false), replacements: z.array(ReplacementSchema).max(2048), limited: z.boolean() }),
]);
export type MediaFolderResult = z.infer<typeof MediaFolderResultSchema>;
export const MediaImagesSchema = z.array(ref).min(1).max(2048);
export const MediaImageStatesSchema = z.array(z.strictObject({
  id: ref, name: refName, status: z.enum(['ok', 'missing', 'changed']), needsPermission: z.boolean(), hash: hash.optional(),
})).max(2048);
export type MediaImageState = z.infer<typeof MediaImageStatesSchema>[number];

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 图片图层、披风，以及嵌套模板图层的图片参数。slot 与磁盘侧的 animationFiles 一一对应。 */
interface ImageSlot {
  slot: string;
  label: string;
  get(): string;
  set(v: string): void;
}
export function animationImageSlots(doc: AnimationDoc): ImageSlot[] {
  const out: ImageSlot[] = [];
  for (const { slot, doc: version } of coverDocuments(doc)) {
    // @ 在图层 ID 中非法，保证版本 v1 的图层 pic 不与当前稿模板层 v1 的参数 pic 碰撞。
    const prefix = slot ? '@' + slot : '';
    for (const layer of version.layers) {
      const image = layerImage(layer);
      if (image) out.push({ slot: prefix + layer.id, label: slot + layer.name, ...image });
      if (layer.type !== 'template') continue;
      const { params, paramTypes } = layer;
      for (const [key, value] of Object.entries(params)) {
        if (paramTypes[key] !== 'texture') continue;
        if (typeof value !== 'string' || (value !== '' && !FILE_REF_RE.test(value) && !value.startsWith('asset:layer-image-'))) continue;
        out.push({ slot: prefix + layer.id + ':' + key, label: slot + layer.name + ' · ' + key, get: () => String(params[key]), set: (v) => { params[key] = v; } });
      }
    }
  }
  return out;
}

/** 打开结果仍按旧约定把缺图的值留空，进入编辑器前把占位装回原位。另存/恢复也走同一条路径。 */
export function withOfflineImages(data: ProjectData): ProjectData {
  if (!data.offlineImages) return data;
  const { offlineImages, ...copy } = structuredClone(data);
  if (!offlineImages) return copy;
  for (const [key, token] of Object.entries(offlineImages.params)) {
    if (!Object.hasOwn(copy.params, key)) copy.params[key] = 'file:' + token;
  }
  if (copy.animation) for (const image of animationImageSlots(copy.animation)) {
    const token = Object.hasOwn(offlineImages.layers, image.slot) && offlineImages.layers[image.slot];
    if (token && image.get() === '') image.set('file:' + token);
  }
  return copy;
}

type Visitor = (kind: ProjectMediaKind, id: string, use: ProjectMediaUse, set: (next: string) => void, previewOnly: boolean) => void;

// 读和改共享同一套遍历。绑定点只记录用途，实际改的是参数定义，保留 $param、动作和所有关键帧。
function visit(data: ProjectData, defs: readonly ParamDef[] | undefined, each: Visitor): void {
  const doc = data.animation;
  const bindings = new Map<string, { use: ProjectMediaUse; previewOnly: boolean }[]>();
  const value = (obj: Record<string, unknown>, key: string, type: string | undefined, use: ProjectMediaUse, previewOnly = false, nested = false) => {
    const v = obj[key];
    if (isParamRef(v)) {
      const list = bindings.get(v.$param) ?? [];
      list.push({ use, previewOnly });
      bindings.set(v.$param, list);
      return;
    }
    const hit = (kind: ProjectMediaKind, current: string, holder = obj, field = key) =>
      each(kind, current, use, (next) => { holder[field] = next; }, previewOnly);
    if (record(v)) {
      if ((type === 'skin' || !type) && v.source === 'user' && typeof v.id === 'string') hit('skin', v.id, v, 'id');
      else if ((type === 'video' || !type) && typeof v.id === 'string' && 'offset' in v && 'speed' in v && 'loop' in v) hit('video', v.id, v, 'id');
      else if ((type === 'font' || !type) && typeof v.family === 'string' && USER_FONT_RE.test(v.family)) hit('font', v.family, v, 'family');
      return;
    }
    if (typeof v !== 'string' || !v) return;
    if (type === 'model') hit('model', v);
    else if ((type === 'structure' || (!type && v.startsWith('user:'))) && isStructureId(v)) hit('structure', v);
    else if ((type === 'sound' || (!type && v.startsWith('allay_user:'))) && isResourceId(v)) hit('sound', v);
    else if (type === 'texture' || !type) {
      if (FILE_REF_RE.test(v)) hit('image', v);
      else if (isAssetRef(v) && (!nested || v.startsWith('asset:layer-image-'))) hit('asset', v);
      else if (USER_TEXTURE_RE.test(v)) hit('texture', v);
    }
  };
  const types = new Map(defs?.map((d) => [d.key, d.type]));
  for (const key of Object.keys(data.params)) value(data.params, key, types.get(key), { key, label: key });
  if (data.shader?.packId) {
    const shader = data.shader;
    each('shader', shader.packId, { label: shader.name }, (next) => { shader.packId = next; }, !shader.enabled);
  }
  if (!doc) return;
  for (const { slot, doc: snapshot } of coverDocuments(doc)) {
    if (!slot) continue;
    const coverVersion = slot.slice(0, -1);
    const label = doc.cover?.versions?.find((v) => v.id === coverVersion)?.name ?? coverVersion;
    visit({ ...data, params: {}, animation: snapshot, shader: undefined }, undefined, (kind, id, use, set) => {
      each(kind, id, { ...use, coverVersion, label: label + ' · ' + use.label }, set, true);
    });
  }
  for (const layer of doc.layers) {
    const use = { layerId: layer.id, label: layer.name };
    if (layer.type === 'template') {
      const { template, params, paramTypes } = layer;
      each('template', template.id + '@' + template.version, use, (next) => {
        const split = next.lastIndexOf('@');
        if (split > 0) { template.id = next.slice(0, split); template.version = next.slice(split + 1); }
      }, false);
      for (const key of Object.keys(params)) {
        const type = paramTypes[key];
        if (type) value(params, key, type, { ...use, key }, type === 'sound' && !!layer.muted, true);
      }
    }
    if (layer.type === 'player') {
      value(layer, 'skin', 'skin', use);
      if (layer.cape) value(layer.cape, 'texture', 'texture', use);
    }
    if (layer.type === 'player' || layer.type === 'entity') {
      const helmet = layer.armor?.head;
      for (const item of [layer.items?.mainHand, layer.items?.offHand, helmet && typeof helmet === 'object' && 'item' in helmet ? helmet.item : undefined]) {
        if (!item || typeof item === 'string' || !item.textures) continue;
        for (const [key, id] of Object.entries(item.textures)) if (USER_TEXTURE_RE.test(id)) value(item.textures, key, 'texture', use);
      }
    }
    if (layer.type === 'image') {
      value(layer, 'image', 'texture', use, layer.referenceOnly === true);
      value(layer, 'video', 'video', use, layer.referenceOnly === true);
    }
    if (layer.type === 'fx') value(layer, 'texture', 'texture', use);
    if (layer.type === 'model') value(layer, 'model', 'model', use);
    if (layer.type === 'structure') value(layer, 'structure', 'structure', use);
    if (layer.type === 'text') value(layer, 'font', 'font', use);
    if ('textures' in layer && layer.textures) for (const key of Object.keys(layer.textures)) value(layer.textures, key, 'texture', use);
  }
  for (const [index, cue] of doc.sounds.entries()) {
    const soundId = cue.id ?? 'sound-' + (index + 1);
    value(cue, 'sound', 'sound', { label: soundId, soundId }, cue.gain === 0 || !!cue.muted);
  }
  for (const param of doc.params) {
    const uses = bindings.get(param.key);
    if (!uses?.length) value(param, 'default', param.type, { label: param.key, key: param.key });
    else for (const { use, previewOnly } of uses) value(param, 'default', param.type, { ...use, key: param.key }, previewOnly);
  }
}

export function collectProjectMedia(data: ProjectData, defs?: readonly ParamDef[]): ProjectMediaRef[] {
  const found = new Map<string, ProjectMediaRef>();
  const seen = new Set<string>();
  visit(withOfflineImages(data), defs, (kind, id, use, _set, previewOnly) => {
    const key = kind + ':' + id;
    const ref: ProjectMediaRef = found.get(key) ?? { kind, id, uses: [], ...(previewOnly && { previewOnly: true }) };
    if (!previewOnly) delete ref.previewOnly;
    const location = JSON.stringify([key, use.layerId, use.key, use.soundId, use.coverVersion]);
    if (!seen.has(location)) ref.uses.push(use);
    seen.add(location);
    found.set(key, ref);
  });
  return [...found.values()];
}

export function remapProjectMedia(data: ProjectData, replacements: readonly ProjectMediaReplacement[], defs?: readonly ParamDef[]): ProjectData {
  const changes = new Map(replacements.map((r) => [r.kind + ':' + r.id, r.nextId]));
  const next = data.offlineImages ? withOfflineImages(data) : structuredClone(data);
  // 先读完整文档再统一改，多个绑定指向同一参数也不会把 A→B、B→C 串成 A→C。
  const apply: (() => void)[] = [];
  visit(next, defs, (kind, id, _use, set) => {
    const mapped = changes.get(kind + ':' + id);
    if (mapped !== undefined) apply.push(() => set(mapped));
  });
  for (const write of apply) write();
  return next;
}
