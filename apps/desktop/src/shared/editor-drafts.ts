// 未完成的编辑只在本机留一份。与客户端临时素材、工程恢复文件分开，接口不收路径。
import { MODEL_LIMITS } from '@allay/assets';
import { isResourceId, TemplateIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { LAYER_ID_RE } from './animation/schema';
import { SKIN_SIZE } from './animation/skin-paint';
import { ModelBytesSchema } from './models';
import { SaveStructureRequestSchema } from './structures';

export const EDITOR_DRAFT_DAYS = 7;
export const MAX_EDITOR_DRAFTS = 12;
export const DraftIdSchema = z.uuidv4();
export const DraftSlotSchema = z.enum(['structure', 'paint']);
export type DraftSlot = z.infer<typeof DraftSlotSchema>;

const name = z.string().min(1).max(300);
const StructureDraftSchema = z.strictObject({
  kind: z.literal('structure'),
  // 保留编辑画布（包括四周的空气）。恢复时只作新结构，不接受覆盖原条目或客户端临时标记。
  data: SaveStructureRequestSchema.refine((r) => r.replaces === undefined && r.draft === undefined && !!r.inventory && !!r.order),
});
export type StructureDraft = z.infer<typeof StructureDraftSchema>;

const edge = z.int().min(1).max(MODEL_LIMITS.textureSide);
const pixelImage = z.strictObject({
  id: z.string().min(1).max(256),
  width: edge,
  height: edge,
  pixels: z.instanceof(Uint8Array),
}).refine((i) => i.pixels.byteLength === i.width * i.height * 4);
const point = z.number().min(0).max(1);
const PaintDraftSchema = z.strictObject({
  kind: z.enum(['skin', 'textures', 'model']),
  name,
  project: TemplateIdSchema,
  layer: z.string().regex(LAYER_ID_RE),
  // 原始模型内容、皮肤引用或纹理对象的指纹。改过来源的同名图层不能直接接上草稿。
  target: z.string().regex(/^[a-f0-9]{64}$/),
  time: z.number().nonnegative(),
  at: z.strictObject({ point: z.tuple([point, point]), t: z.number().nonnegative() }).optional(),
  images: z.array(pixelImage).min(1).max(MODEL_LIMITS.textures),
  // 可编辑形状的模型只记几何和动作，贴图用上面的原始像素，自动记录时不用做 PNG 编码。
  model: ModelBytesSchema.nullable(),
  shape: z.boolean(),
  tool: z.enum(['brush', 'eraser', 'fill', 'pick', 'select', 'add']),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  size: z.int().min(1).max(4),
  active: z.string().max(256),
  outer: z.boolean(),
  showOuter: z.boolean(),
  yaw: z.number().min(-360).max(360),
  pitch: z.number().min(-90).max(90),
  selected: z.int().min(0).max(255),
  bone: z.int().min(-1).max(63),
}).refine(({ images, kind, model, shape, tool }) => {
  if (new Set(images.map((i) => i.id)).size !== images.length) return false;
  if (images.reduce((n, i) => n + i.width * i.height, 0) > MODEL_LIMITS.texturePixels) return false;
  if ((tool === 'select' || tool === 'add') && !shape) return false;
  if (kind === 'model') return !!model && (shape ? images.length === 1 && images[0]?.id === 'model-texture:0' : images.every((i) => /^model-texture:(?:[0-9]|[1-5][0-9]|6[0-3])$/.test(i.id)));
  if (model || shape) return false;
  if (kind === 'textures') return images.every((i) => isResourceId(i.id));
  const [skin] = images;
  return images.length === 1 && skin?.id === 'skin' && skin.width === SKIN_SIZE && skin.height === SKIN_SIZE;
});
export type PaintDraft = z.infer<typeof PaintDraftSchema>;
export const EditorDraftSchema = z.discriminatedUnion('kind', [StructureDraftSchema, PaintDraftSchema]);
export type EditorDraft = z.infer<typeof EditorDraftSchema>;
export const draftSlot = (kind: EditorDraft['kind']): DraftSlot => kind === 'structure' ? 'structure' : 'paint';

// 内嵌组件只经已有接口把 .bbmodel 交给主进程。页面不能向 write 塞入组件草稿。
export const ComponentDraftSchema = z.strictObject({ kind: z.literal('component'), name, model: ModelBytesSchema });
export const StoredEditorDraftSchema = z.discriminatedUnion('kind', [StructureDraftSchema, PaintDraftSchema, ComponentDraftSchema]);
export type StoredEditorDraft = z.infer<typeof StoredEditorDraftSchema>;
export const DraftInfoSchema = z.strictObject({
  id: DraftIdSchema,
  kind: z.enum(['structure', 'model', 'skin', 'textures', 'component', 'unreadable']),
  name,
  savedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type DraftInfo = z.infer<typeof DraftInfoSchema>;
export const DraftListSchema = z.array(DraftInfoSchema).max(MAX_EDITOR_DRAFTS);
export const ModelDraftResultSchema = z.union([z.literal('clean'), DraftInfoSchema, z.null()]);
export type ModelDraftResult = z.infer<typeof ModelDraftResultSchema>;
