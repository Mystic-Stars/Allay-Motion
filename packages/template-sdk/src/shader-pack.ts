// 工程只记选择。文件内容只走宿主协议，不进入模板的运行时契约。
import { MAX_DURATION_SECONDS } from './limits';
import { z } from 'zod';

const MiB = 1024 * 1024;
export const shaderPackIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const shaderPackPathSchema = z.string().min(1).max(512).refine((s) =>
  s.split('/').every((part) => part.length > 0 && part.length <= 255 && !/[.: ]$/.test(part) && !/[\\:<>"|?*]/.test(part) &&
    !Array.from(part).some((c) => c.charCodeAt(0) < 32) && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)),
);
export const shaderPackInfoSchema = z.strictObject({ id: shaderPackIdSchema, name: z.string().min(1).max(512), error: z.string().max(512).optional() });
export type ShaderPackInfo = z.infer<typeof shaderPackInfoSchema>;
export const shaderPackDataSchema = z.strictObject({
  files: z.record(shaderPackPathSchema, z.string().max(2 * MiB)),
  textures: z.record(shaderPackPathSchema, z.instanceof(Uint8Array).refine((b) => b.byteLength <= 32 * MiB)),
  mcVersion: z.int().min(10000).max(9999999),
}).refine(({ files, textures }) => {
  if (Object.keys(files).length + Object.keys(textures).length > 4096) return false;
  let total = 0;
  for (const source of Object.values(files)) {
    // SDK 也在只有 ES 库声明的模板类型检查中使用。
    let size = 0;
    for (const c of source) {
      const n = c.codePointAt(0)!;
      size += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    }
    if (size > 2 * MiB || (total += size) > 16 * MiB) return false;
  }
  for (const png of Object.values(textures)) if ((total += png.byteLength) > 64 * MiB) return false;
  return true;
}, 'Shader pack size limit exceeded');
export type ShaderPackData = z.infer<typeof shaderPackDataSchema>;

const axis = z.number().min(-1e6).max(1e6);
const seconds = z.number().min(0).max(MAX_DURATION_SECONDS);
/** 仅允许从用户选中的光影包内切换已有维度，绝不把用户字符串拼进源码或文件路径。 */
export const shaderDimensionSchema = z.enum(['overworld', 'the_nether', 'the_end']);
export type ShaderDimension = z.infer<typeof shaderDimensionSchema>;
export const shaderClimateSchema = z.strictObject({
  biome: z.string().min(1).max(128).regex(/^[a-z0-9_.-]+(?::[a-z0-9_./-]+)?$/).optional(),
  weather: z.enum(['animation', 'clear', 'rain', 'snow', 'thunder']),
  strength: z.number().min(0).max(1),
});
export const shaderSceneSchema = z.strictObject({
  climate: shaderClimateSchema.optional(),
  worldTime: z.strictObject({ start: z.int().min(0).max(23999), speed: z.number().min(-24000).max(24000) }).optional(),
  interval: z.strictObject({ from: seconds, to: seconds }).refine((i) => i.from <= i.to).optional(),
  light: z.strictObject({ position: z.tuple([axis, axis, axis]), level: z.int().min(0).max(15), color: z.string().regex(/^#[a-f\d]{6}$/i).optional() }).optional(),
});
/** 名字和值都只有字母、数字和少数符号，不含空白和换行。是不是包里真有的选项由 parseProperties 按包的源码核对 */
export const shaderOptionsSchema = z.record(z.string().regex(/^[A-Za-z_]\w{0,127}$/), z.string().regex(/^[\w.+-]{1,128}$/)).refine((o) => Object.keys(o).length <= 4096);
export const shaderSettingsSchema = shaderSceneSchema.extend({
  // 尚未选择包也可以给模板传场景灯光。空 ID 不能启用或用于读取文件。
  packId: z.union([shaderPackIdSchema, z.literal('')]),
  name: z.string().max(512),
  enabled: z.boolean(),
  dimension: shaderDimensionSchema.optional(),
  /** 没有物体的地方画光影自己的天空，画面因此不透明。缺省关：导出要留透明通道 */
  sky: z.boolean().optional(),
  options: shaderOptionsSchema,
}).refine(s => s.packId ? !!s.name : !s.enabled && !s.name && !Object.keys(s.options).length);
export type ShaderSettings = z.infer<typeof shaderSettingsSchema>;

/** 技术细节只给可展开的诊断区。界面按 code 翻译说明。 */
export const shaderIssueSchema = z.strictObject({
  code: z.enum(['missing', 'compute', 'geometry', 'tessellation', 'unsupported', 'load', 'draw', 'timeout', 'options', 'native']),
  detail: z.string().max(2048).optional(),
});
export type ShaderIssue = z.infer<typeof shaderIssueSchema>;

export function shaderIssueOf(error: unknown): ShaderIssue | undefined {
  if (!error || typeof error !== 'object' || !('shaderIssue' in error)) return undefined;
  return shaderIssueSchema.safeParse(error.shaderIssue).data;
}

/** 决定编译出什么程序的三项 */
export const shaderProgramSchema = z.object({ packId: shaderPackIdSchema, options: shaderOptionsSchema, dimension: shaderDimensionSchema.optional() });
export type ShaderProgram = z.infer<typeof shaderProgramSchema>;
/** 换维度可能要换整套程序；气候、时刻等只更新 uniform。 */
export function sameShaderProgram(a?: ShaderProgram, b?: ShaderProgram): boolean {
  if (!a || !b) return !a?.packId && !b?.packId;
  return a.packId === b.packId && (a.dimension ?? 'overworld') === (b.dimension ?? 'overworld') && Object.keys(a.options).length === Object.keys(b.options).length &&
    Object.entries(a.options).every(([name, value]) => b.options[name] === value);
}
