// 工程文件 .allay（docs/01-product-architecture.md 1.9）与 project 命名空间的 IPC 数据。
// 渲染进程看不到路径：打开、保存的工程用主进程签发的不透明句柄表示；texture 参数里用户选的图片是 file:<引用>，
// 主进程保存时换成 files 里的本机路径，打开时再签发新的引用（1.6 第 6 条）。
import { RenderModeSchema, shaderSettingsSchema, SkinValueSchema, VideoValueSchema, TemplateIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { AnimationDocSchema } from './animation/schema';
import { ProjectMediaHintsSchema } from './project-media';
import { ProjectLockSchema } from './project-lock';
import { DEFAULT_KEY_COLOR, ExportPresetSchema, KeyColorSchema } from './export';

export const PROJECT_FORMAT_VERSION = 1;
export const PROJECT_EXTENSION = 'allay';
/** 工程文件大小上限（纯 JSON，正常不过几 KB）。动画文档展开排版后最多大几倍，要比 MAX_ANIMATION_CHARS 宽得多 */
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024;
export const MAX_RECENTS = 10;

const ParamKey = z.string().regex(/^[a-z][a-zA-Z0-9]*$/).max(64);
const ImageSlot = z.string().regex(/^(?:@v[1-9]\d{0,7}:)?[a-z0-9][a-z0-9-]{0,31}(:[a-z][a-zA-Z0-9]{0,63})?$/);
const AssetSourceSchema = z.strictObject({ id: TemplateIdSchema, version: z.string().min(1).max(64) });
const ImageProof = z.strictObject({ hash: z.string().regex(/^[0-9a-f]{64}$/).optional(), proof: z.string().regex(/^[0-9a-f]{64}$/).optional() });
/** 路径始终保存在主进程。离线的图只给一个不能用于读取的引用。 */
const OfflineImagesSchema = z.strictObject({
  params: z.record(ParamKey, z.uuid()).refine((p) => Object.keys(p).length <= 128),
  layers: z.record(ImageSlot, z.uuid()),
});
const ParamsSchema = z.record(ParamKey, z.json()).refine((p) => Object.keys(p).length <= 128, 'too many params');

// 普通模板工程只存参数值，没有 manifest。皮肤由 source 判别，视频由完整的播放参数形状判别，其余历史值仍按 JSON 原样往返。
function validMediaRef(value: z.infer<typeof ParamsSchema>[string]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  if ('id' in value && 'loop' in value && 'offset' in value && 'speed' in value) return VideoValueSchema.safeParse(value).success;
  return (value.source !== 'default' && value.source !== 'user' && value.source !== 'preset') || SkinValueSchema.safeParse(value).success;
}

export const ProjectOutputSchema = z.strictObject({
  width: z.int().min(16).max(8192),
  height: z.int().min(16).max(8192),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]),
});

export const ProjectExportSchema = z.strictObject({
  preset: ExportPresetSchema,
  quality: z.enum(['draft', 'standard', 'high', 'ultra']),
  shutterAngle: z.number().min(0).max(360),
  /** 绿幕 MP4 的底色（M7）；旧工程没有这一项时用 #00FF00 */
  key: KeyColorSchema.default(DEFAULT_KEY_COLOR),
  /** 渲染方式；缺省 realtime，那时不写进文件，旧版本的应用照样能读 */
  render: RenderModeSchema.optional(),
});

export const ProjectPreviewSchema = z.strictObject({
  background: z.enum(['checker', 'sample', 'solid']),
});

/** 音频（2026-11 反馈）：空间音效开关。旧工程没有这一项，按关闭处理 */
export const ProjectAudioSchema = z.strictObject({ spatial: z.boolean() });

/** 渲染进程交给主进程保存的内容（不含 files：file: 引用留在 params 里，由主进程换成路径） */
export const ProjectDataSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  template: z.strictObject({ id: TemplateIdSchema, version: z.string().min(1).max(64) }),
  params: ParamsSchema.refine((params) => Object.values(params).every(validMediaRef), 'invalid media parameter'),
  output: ProjectOutputSchema,
  export: ProjectExportSchema,
  preview: ProjectPreviewSchema,
  audio: ProjectAudioSchema.optional(),
  /** 只是记一笔保存时启用了哪些层（1.9） */
  resourceHint: z.array(z.string().max(200)).max(64),
  /** 仅用于重新取 asset: 图片，不允许凭此覆盖该模板。 */
  assetSource: AssetSourceSchema.optional(),
  mediaHints: ProjectMediaHintsSchema.optional(),
  dependencyLock: ProjectLockSchema.optional(),
  offlineImages: OfflineImagesSchema.optional(),
  /**
   * 自建动画的文档（docs/animation-editor.md 5.1）。有它时工程的模板就是从它生成的，template 只是它的标识；
   * 没有它的是普通工程（旧工程都没有）
   */
  animation: AnimationDocSchema.optional(),
  /**
   * 光影（2026-12-15）：选中的本机光影包、选项、游戏时间、生效区间和镜头里固定的方块光源。
   * 工程层级的全局设定：换模板时保持；没有这一项就是不用光影（旧工程都没有）
   */
  shader: shaderSettingsSchema.optional(),
});
export type ProjectData = z.infer<typeof ProjectDataSchema>;

/** 磁盘上的 .allay */
export const ProjectFileSchema = z.looseObject({
  formatVersion: z.literal(PROJECT_FORMAT_VERSION),
  appVersion: z.string().max(64).optional(),
  name: z.string().max(120).catch('').default(''),
  template: z.strictObject({ id: TemplateIdSchema, version: z.string().min(1).max(64) }),
  params: ParamsSchema.catch({}).default({}).transform((params) => Object.fromEntries(Object.entries(params).filter(([, value]) => validMediaRef(value)))),
  output: ProjectOutputSchema.catch({ width: 1920, height: 1080, fps: 60 }).default({ width: 1920, height: 1080, fps: 60 }),
  export: ProjectExportSchema.catch({ preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: DEFAULT_KEY_COLOR }).default({ preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: DEFAULT_KEY_COLOR }),
  preview: ProjectPreviewSchema.catch({ background: 'checker' }).default({ background: 'checker' }),
  audio: ProjectAudioSchema.catch({ spatial: false }).default({ spatial: false }),
  files: z.record(ParamKey, z.string().max(4096)).catch({}).default({}).refine((p) => Object.keys(p).length <= 128),
  resourceHint: z.array(z.string().max(200)).max(64).catch([]).default([]),
  assetSource: AssetSourceSchema.optional().catch(undefined),
  mediaHints: ProjectMediaHintsSchema.optional().catch(undefined),
  dependencyLock: ProjectLockSchema.optional(),
  /** 每张图的本机授权凭据与内容摘要，旧工程和外来工程保留引用、等用户重新选择。 */
  imageProofs: z.record(z.string().max(112), ImageProof).optional().catch(undefined),
  /** 自建动画；坏了时整个工程打不开（catch 成 undefined 会把动画工程当成缺了模板的普通工程） */
  animation: AnimationDocSchema.optional(),
  /** 自建动画里图片图层用的本机图片：图层 id → 本机路径（同 files，文档里存成空，打开时重新签发引用；第三轮） */
  animationFiles: z.record(ImageSlot, z.string().max(4096)).catch({}).default({}),
  /** 光影；坏了只丢这一项（按无光影打开），工程照常可用 */
  shader: shaderSettingsSchema.optional().catch(undefined),
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;

export const ProjectHandleSchema = z.uuid();

export type ProjectOpenFailure = { canceled?: false; ok: false; error: 'unreadable' | 'invalid' | 'too-new' | 'too-large' | 'missing' };

export interface OpenedProject {
  canceled?: false;
  ok: true;
  handle: string;
  /** 文件名（不含扩展名），界面上当工程名 */
  name: string;
  data: ProjectData;
  /** 找不到的图片所对应的参数键与图层名，原位置在 data.offlineImages 中。 */
  missingFiles: string[];
  /** 其中需要用户重新选择的本机图片数量。 */
  unapprovedFiles?: number;
  /** 工程参数或动画参数默认值引用的用户皮肤缺失；保留引用，重新导入后可恢复。 */
  missingSkins: { key: string; id: string }[];
  /** 工程参数或动画参数默认值引用的本机视频缺失。 */
  missingVideos: { key: string; id: string }[];
}

export type ProjectOpenResult = { canceled: true } | ProjectOpenFailure | OpenedProject;

/** 从恢复文件找回的工程：没存过的、原文件已经不在的没有句柄（保存时重新选位置） */
export type ProjectRecoverResult = ProjectOpenFailure | (Omit<OpenedProject, 'handle' | 'name'> & { handle: string | null; name: string | null });

export type ProjectSaveResult = { canceled: true } | { canceled?: false; ok: false; error: 'not-writable' | 'unknown-handle' | 'save-too-large' | 'backup-failed' } | { canceled?: false; ok: true; handle: string; name: string; mediaHints?: ProjectData['mediaHints']; dependencyLock?: ProjectData['dependencyLock'] };

/** 工程是哪一种：模板工程、自建动画、封面（带 cover 的动画文档） */
export const PROJECT_KINDS = ['template', 'animation', 'cover'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

/** 恢复编号只在主进程本次运行有效。清单只给名称和时间，不传槽位、文件路径或工程内容。 */
export const RecoveryIdSchema = z.uuid();
export const RecoveryInfoSchema = z.strictObject({
  id: RecoveryIdSchema,
  name: z.string().max(255).regex(/^[^\\/\r\n\0]*$/),
  kind: z.enum(PROJECT_KINDS),
  savedAt: z.iso.datetime(),
});
export type RecoveryInfo = z.infer<typeof RecoveryInfoSchema>;
export const RecoveryListSchema = z.array(RecoveryInfoSchema).max(3).refine((entries) => new Set(entries.map((v) => v.id)).size === entries.length);

export const ProjectVersionSchema = z.strictObject({
  id: z.uuid(), kind: z.enum(PROJECT_KINDS), bytes: z.int().positive().max(MAX_PROJECT_BYTES), savedAt: z.iso.datetime(),
});
export type ProjectVersion = z.infer<typeof ProjectVersionSchema>;

export function projectKind(p: { animation?: { cover?: unknown } | undefined }): ProjectKind {
  if (!p.animation) return 'template';
  return p.animation.cover ? 'cover' : 'animation';
}

export interface RecentProject {
  /** 不透明句柄：openRecent 用 */
  id: string;
  name: string;
  /** 所在文件夹，只用于显示 */
  folder: string;
  /** 上次打开或保存的时间（ISO） */
  at: string;
  /** 旧版本记下的没有种类，再打开一次就有了 */
  kind?: ProjectKind;
}
