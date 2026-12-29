// 图层只存确切的模板引用、参数值和少量类型信息。安装包或文档里的 JS、路径不会从这里进入引擎。
import {
  BlockListEntrySchema, CameraPathPointSchema, FontDefaultSchema, LayerTemplateRefSchema,
  PARAM_KEY_RE, PARAM_TYPES, SkinValueSchema, VideoValueSchema, type ParamType,
} from '@allay/template-sdk';
import { z } from 'zod';
import type { BindingKind, Layer } from './schema';

const key = z.string().max(64).regex(PARAM_KEY_RE);
/** 任意文本和资源引用共用这个槽。过外部客户端边界时要按可能的资源引用处理。 */
export const TemplateParamStringSchema = z.string().max(65_536);
/** 参数值按 SDK 支持的具体形状收取，拒绝任意深度 JSON 及内嵌绑定，取到真实定义后再按定义清洗。 */
export const TemplateParamValueSchema = z.union([
  TemplateParamStringSchema, z.number(), z.boolean(), z.null(),
  z.tuple([z.number(), z.number(), z.number(), z.number()]),
  z.array(BlockListEntrySchema).max(64), z.array(CameraPathPointSchema).max(16),
  FontDefaultSchema, SkinValueSchema, VideoValueSchema,
]);
export const TemplateParamKeySchema = key;
export const TemplateLayerFields = {
  template: LayerTemplateRefSchema,
  paramTypes: z.record(key, z.enum(PARAM_TYPES)).refine((x) => Object.keys(x).length <= 128).default({}),
  /** 正常播放取完整一段。时间轴拆分后各自只播原动画的一部分，避免在剪点从头重播。 */
  sourceRange: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).refine(([a, b]) => a < b).optional(),
  muted: z.boolean().optional(),
};
export type TemplateLayer = Extract<Layer, { type: 'template' }>;

/** 只允许和动画已有参数类型兼容的绑定。在模板缺失时，仍可按存下的类型编辑绑定或删除参数。 */
export function templateBindingKind(type: ParamType | undefined): BindingKind | null {
  switch (type) {
    case 'angle': case 'integer': case 'seed': return 'number';
    case 'block': case 'item': case 'text': case 'color': case 'font': case 'texture': case 'structure':
    case 'skin': case 'number': case 'sound': case 'duration': case 'video': return type;
    default: return null;
  }
}

/** 顺序与图层栈无关。调整位置、参数和图层次序时仍可只走 setParams。 */
export function layerTemplates(doc: { layers: readonly { type: string; template?: { id: string; version: string }; hidden?: boolean | undefined }[] }) {
  const refs = new Map<string, { id: string; version: string }>();
  for (const l of doc.layers) {
    if (l.type !== 'template' || !l.template || l.hidden) continue;
    refs.set(`${l.template.id}@${l.template.version}`, l.template);
  }
  return Array.from(refs.keys()).sort().map((k) => refs.get(k)!);
}
