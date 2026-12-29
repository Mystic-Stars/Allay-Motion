// 宿主与引擎 Worker 之间的协议数据（docs/02-engine.md 2.3）。
// 线程边界两侧都用这些 schema 校验：Worker 校验宿主发来的请求，宿主校验 Worker 交回的结果。
// 放在 template-sdk 是因为引擎只能依赖 three、template-sdk、assets（1.4），而这些 schema 需要 zod。
import { MAX_DURATION_SECONDS } from './limits';
import { z } from 'zod';
import { shaderIssueSchema, shaderPackDataSchema, shaderSettingsSchema } from './shader-pack';
import { MAX_LAYER_TEMPLATES, PARAM_KEY_RE, TemplateManifestSchema } from './manifest';
import type { ParamValue } from './runtime';

export const ParamValueSchema: z.ZodType<ParamValue> = z.lazy(() =>
  z.union([z.number(), z.string(), z.boolean(), z.null(), z.array(ParamValueSchema), z.record(z.string(), ParamValueSchema)]),
);
export const ParamValuesSchema = z.record(z.string(), ParamValueSchema);

export { TemplateManifestSchema, type TemplateManifest } from './manifest';

export const OutputSettingsSchema = z.strictObject({
  width: z.int().min(16).max(8192),
  height: z.int().min(16).max(8192),
  fps: z.int().min(1).max(240),
});
export type OutputSettings = z.infer<typeof OutputSettingsSchema>;

/** 模板源码上限（04-templates.md 4.8 第 3 步） */
export const MAX_TEMPLATE_CODE_BYTES = 1024 * 1024;

/** 与模板源码同一个上限，过同一套检查 */
export const ScriptModuleSchema = z.string().min(1).max(MAX_TEMPLATE_CODE_BYTES);

/** 只能由宿主填入。装载前与主模板一样逐个查验源码，子模块不能继续声明依赖。 */
export const LayerModuleSchema = z.strictObject({
  manifest: TemplateManifestSchema.refine((m) => !m.extends && !m.templateLayers?.length, 'a layer must resolve to a standalone script'),
  code: ScriptModuleSchema,
  hidden: z.array(z.string().max(64).regex(PARAM_KEY_RE)).max(128),
});
export type LayerModule = z.infer<typeof LayerModuleSchema>;
/** 子模板贴图的资源通道前缀，宿主按本次装载的确切版本清单核对。 */
export const LAYER_ASSET_PREFIX = 'layer-asset:';

export const LoadRequestSchema = z.strictObject({
  manifest: TemplateManifestSchema,
  shader: z.strictObject({ settings: shaderSettingsSchema, data: shaderPackDataSchema.nullable() }).optional(),
  code: z.string().min(1).max(MAX_TEMPLATE_CODE_BYTES),
  /** 动画文档自带的脚本，编译好的单独一个模块（docs/animation-editor.md 第 15 节）。没有就不给 */
  script: ScriptModuleSchema.optional(),
  layerModules: z.array(LayerModuleSchema).max(MAX_LAYER_TEMPLATES).optional(),
  params: ParamValuesSchema,
  output: OutputSettingsSchema,
  resourceStamp: z.string().max(256),
  /** 仅动画编辑器的预览实例开启，导出和独立回读忽略。 */
  cachePreview: z.boolean().optional(),
  /** text 参数缺值时按这个语言取默认值（4.4）；缺省英文 */
  locale: z.string().max(16).optional(),
});
export type LoadRequest = z.infer<typeof LoadRequestSchema>;

/**
 * 引擎替一个 cue 选定的音效变体（02-engine.md 2.10）：file 是带命名空间的音效名（sounds.json 里的 name），
 * volume、pitch 是 sounds.json 给这个变体的系数（播放时分别乘到 gain、rate 上）。
 */
export const AudioCueVariantSchema = z.strictObject({
  file: z.string().min(1).max(256),
  volume: z.number().min(0).max(16),
  pitch: z.number().min(0).max(16),
  /** 衰减距离（格），sounds.json 的 attenuation_distance，没写时游戏取 16（空间音效用） */
  attenuation: z.number().min(1).max(1024).optional(),
});
export type AudioCueVariant = z.infer<typeof AudioCueVariantSchema>;

/** 裁掉的关键帧仍可位于片段开头以前，向左拉回时恢复。相邻两键间按音量倍率线性插值。 */
export const MAX_AUDIO_GAIN_KEYS = 256;
export const AudioGainKeysSchema = z.array(z.strictObject({
  t: z.number().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  v: z.number().min(0).max(2),
})).min(1).max(MAX_AUDIO_GAIN_KEYS).refine((keys) => keys.every((key, i) => !i || key.t > keys[i - 1]!.t), 'gain keys must be strictly ordered');
export type AudioGainKey = z.infer<typeof AudioGainKeysSchema>[number];

/** offset 用音源的秒数，时长、淡化和音量关键帧用时间轴的秒数。 */
export const AudioClipTimingSchema = z.strictObject({
  offset: z.number().nonnegative().optional(),
  trimStart: z.number().nonnegative().optional(),
  duration: z.number().positive().optional(),
  fadeIn: z.number().nonnegative().optional(),
  fadeOut: z.number().nonnegative().optional(),
  gainKeys: AudioGainKeysSchema.optional(),
});

export const AudioCueSchema = z.strictObject({
  sound: z.string(),
  at: z.number(),
  gain: z.number(),
  rate: z.number(),
  pan: z.number(),
  ...AudioClipTimingSchema.shape,
  /** 选定的变体；资源栈里没有这个音效事件时为 null（宿主静音并给警告） */
  variant: AudioCueVariantSchema.nullable(),
  /**
   * 声源相对听者的位置，单位是格：+x 右、+y 上、-z 正前方（模板的 cue 选项 position）。模板给了才有；
   * 宿主打开“空间音效”时据此做原版的线性衰减和左右定位（decisions.md“2026-11 反馈：素材与音效”）。
   */
  spatial: z.strictObject({ x: z.number(), y: z.number(), z: z.number() }).optional(),
});
export type AudioCue = z.infer<typeof AudioCueSchema>;

// ---- 结构化诊断（docs/code-editing-and-mcp-plan.md H5、H12） ----

/**
 * 诊断的种类：
 * - compile：装载前的预检（语法错误、出现 import、源码过大）
 * - load：模块求值失败、默认导出不对
 * - setup / update：模板的 setup()、update(t) 抛错，或 setup() 的返回值不合契约
 * - render：画面没能画完整（素材取不到、显存不足、显卡中断）
 * - watchdog：在时限内没有返回，Worker 已被终止
 * - determinism：开发构建在 update(t) 里拦到 Math.random 等；同一帧穿插渲染后不一致
 * - rule：静态规则检查的提示（不替代运行时的拦截与比对）
 */
export const DIAGNOSTIC_KINDS = ['compile', 'load', 'setup', 'update', 'render', 'watchdog', 'determinism', 'rule'] as const;
export type DiagnosticKind = (typeof DIAGNOSTIC_KINDS)[number];

export const DiagnosticSeveritySchema = z.enum(['error', 'warning']);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

/** 诊断里文字的上限：错误信息来自模板代码，限长后才交给界面 */
export const MAX_DIAGNOSTIC_MESSAGE = 2000;

const diagnosticBase = {
  severity: DiagnosticSeveritySchema,
  /** 稳定的错误码（小写、连字符），界面和测试按它判断，不解析 message */
  code: z.string().regex(/^[a-z][a-z0-9-]*$/).max(64),
  /** 给人看的细节（英文，来自引擎或模板抛出的错误） */
  message: z.string().max(MAX_DIAGNOSTIC_MESSAGE),
  /** 模板源码里的位置，从 1 开始数；拿不到可靠位置时不带（不编造） */
  line: z.int().min(1).optional(),
  column: z.int().min(1).optional(),
};
/** 出错时的时刻（秒） */
const atTime = { t: z.number().optional() };

export const TemplateDiagnosticSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('compile'), ...diagnosticBase }),
  z.strictObject({ kind: z.literal('load'), ...diagnosticBase }),
  z.strictObject({ kind: z.literal('setup'), ...diagnosticBase }),
  z.strictObject({ kind: z.literal('update'), ...diagnosticBase, ...atTime }),
  z.strictObject({ kind: z.literal('render'), ...diagnosticBase, ...atTime }),
  z.strictObject({
    kind: z.literal('watchdog'),
    ...diagnosticBase,
    /** 超时的调用（load、render、renderFrame 等） */
    operation: z.string().max(64),
    timeoutMs: z.number().min(0),
  }),
  z.strictObject({ kind: z.literal('determinism'), ...diagnosticBase, ...atTime }),
  z.strictObject({ kind: z.literal('rule'), ...diagnosticBase }),
]);
export type TemplateDiagnostic = z.infer<typeof TemplateDiagnosticSchema>;
export const TemplateDiagnosticsSchema = z.array(TemplateDiagnosticSchema).max(200);

/**
 * 错误对象上带的诊断（引擎的 TemplateError、宿主的看门狗错误、源码预检错误都挂在 `diagnostic` 字段上）。
 * 跨线程传来的错误也走这里：字段不合 schema 就当没有。
 */
export function diagnosticOf(error: unknown): TemplateDiagnostic | null {
  if (!error || typeof error !== 'object') return null;
  const parsed = TemplateDiagnosticSchema.safeParse((error as { diagnostic?: unknown }).diagnostic);
  return parsed.success ? parsed.data : null;
}

/** 截断给人看的文字 */
export function clipDiagnosticMessage(message: string): string {
  return message.length <= MAX_DIAGNOSTIC_MESSAGE ? message : `${message.slice(0, MAX_DIAGNOSTIC_MESSAGE - 1)}…`;
}

export const LoadResultSchema = z.strictObject({
  duration: z.number().min(0.1).max(MAX_DURATION_SECONDS),
  cutTime: z.number().nullable(),
  audioCues: z.array(AudioCueSchema),
  warnings: z.array(z.string()),
  shaderIssue: shaderIssueSchema.optional(),
  /**
   * 静态规则检查的提示（rule 类诊断，H12）。由宿主在交给引擎之前算出并附上；引擎自己不填。
   * 可选字段：旧的调用方只看 warnings。
   */
  diagnostics: TemplateDiagnosticsSchema.optional(),
});
export type LoadResult = z.infer<typeof LoadResultSchema>;

/** realtime：和预览一样的采样数；high：导出时让每帧多花时间，换更干净的画面。目前只对光影起作用 */
export const RENDER_MODES = ['realtime', 'high'] as const;
export const RenderModeSchema = z.enum(RENDER_MODES);
export type RenderMode = z.infer<typeof RenderModeSchema>;

const BoxCorner = z.tuple([z.number(), z.number(), z.number()]);
/** 各部分内容的包围盒（TemplateInstance.content），按 id */
export const ContentBoundsSchema = z.record(z.string().max(200), z.strictObject({ min: BoxCorner, max: BoxCorner }));
export type ContentBounds = z.infer<typeof ContentBoundsSchema>;

/** 脚本控制了哪些图层的哪些属性、输出了什么（TemplateInstance.script） */
export const ScriptReportSchema = z.strictObject({
  controlled: z.record(z.string().max(200), z.array(z.string().max(64)).max(200)),
  logs: z.array(z.string().max(500)).max(50),
});
export type ScriptReport = z.infer<typeof ScriptReportSchema>;

/** 转成关键帧时一次最多取多少个时刻：分批取，每批都在看门狗的时限里 */
export const MAX_SCRIPT_SAMPLES = 120;
export const ScriptSampleTimesSchema = z.array(z.number().min(0).max(MAX_DURATION_SECONDS)).min(1).max(MAX_SCRIPT_SAMPLES);
/** 脚本在这几个时刻写出的值 */
export const ScriptSamplesSchema = z.strictObject({
  /** 写到过多少条属性：取完一遍后变多了，说明前面几批漏了，要重取 */
  known: z.int().min(0),
  /** copy 是第几份副本，不是副本时为 −1；镜头的 layer 是 $camera 或 “图层编号.camera”，角度是度 */
  tracks: z.array(z.strictObject({ layer: z.string().max(200), copy: z.int().min(-1), prop: z.string().max(64), values: z.instanceof(Float64Array) })).max(200_000),
  copies: z.array(z.strictObject({ layer: z.string().max(200), copy: z.int().min(0), delay: z.number().min(0), offset: z.tuple([z.number(), z.number(), z.number()]), /** 只有平移，没有转角和缩放 */ plain: z.boolean(), block: z.string().max(200).optional() })).max(4096 * 16),
});
export type ScriptSamples = z.infer<typeof ScriptSamplesSchema>;

// ---- 在画面上画贴图（packages/engine/src/paint.ts），只在宿主和预览引擎之间用 ----
const PaintLayerId = z.string().min(1).max(100);
const paintSize = z.number().int().min(1).max(4096);
/** 一张能画的贴图：id 是玩家的皮肤（skin）或贴图的资源 ID；像素是直通 alpha 的 RGBA8，第一行是顶部 */
const PaintImageSchema = z
  .strictObject({ id: z.string().min(1).max(256), width: paintSize, height: paintSize, pixels: z.instanceof(Uint8Array) })
  .refine((p) => p.pixels.length === p.width * p.height * 4, 'pixels do not match the size');
export type PaintImage = z.infer<typeof PaintImageSchema>;
export const LivePaintSchema = z.strictObject({
  /** 第一个是正在编辑的图层；其余的跟着一起换 */
  layers: z.array(PaintLayerId).min(1).max(256),
  /** 编辑时把对象转一个角度看（度），不影响动画：先绕竖轴 yaw，再往前后倒 pitch */
  yaw: z.number().min(-360).max(360),
  pitch: z.number().min(-90).max(90),
  images: z.array(PaintImageSchema).min(1).max(64),
  /** 编辑模型的形状时：改过的 ModelData（引擎用 @allay/assets 的 ModelDataSchema 再校验），贴图是 images 里的 model-texture:0 */
  model: z.unknown().optional(),
});
export type LivePaint = z.infer<typeof LivePaintSchema>;

export const PaintPickSchema = z.strictObject({
  layer: PaintLayerId,
  t: z.number(),
  /** 画面上的点：左上角 (0, 0)，右下角 (1, 1) */
  points: z.array(z.tuple([z.number(), z.number()])).max(256),
});
export type PaintPick = z.infer<typeof PaintPickSchema>;
/** 每个点依次穿过的贴图像素 [贴图, x, y]，由近到远；正在编辑时只算编辑中的那几张 */
export const PaintHitsSchema = z.array(z.array(z.tuple([z.string(), z.number().int(), z.number().int()])).max(64)).max(256);
export type PaintHits = z.infer<typeof PaintHitsSchema>;

const ScreenPoint = z.tuple([z.number(), z.number()]);
const GridCell = z.tuple([z.int(), z.int(), z.int()]);
/** 模型图层的骨骼在画面上的什么地方；给了 point 时另外说点中的是哪一块骨骼、结构里的哪一格；cell 是要量的结构的一格；给了 anchors 时另外说这几个部位在哪里 */
export const RigRequestSchema = z.strictObject({ layer: PaintLayerId, t: z.number(), point: ScreenPoint.optional(), cell: GridCell.optional(), anchors: z.array(z.string().max(256)).max(256).optional() });
export type RigRequest = z.infer<typeof RigRequestSchema>;
export const RigSchema = z.strictObject({
  bones: z.array(z.strictObject({
    name: z.string(),
    /** 在这个列表里的下标，−1 是没有 */
    parent: z.int(),
    /** 轴心；在镜头后面时为 null */
    at: ScreenPoint.nullable(),
    /** 骨骼图层的 x、y、z 每加 1，轴心在画面上走多少 */
    move: z.tuple([ScreenPoint, ScreenPoint, ScreenPoint]),
    /** rotX、rotY、rotZ 各自的转动平面：角度增加是从 u 转向 v */
    turn: z.tuple([z.strictObject({ u: ScreenPoint, v: ScreenPoint }), z.strictObject({ u: ScreenPoint, v: ScreenPoint }), z.strictObject({ u: ScreenPoint, v: ScreenPoint })]),
    /** 末端现在在哪里，用模型图层父级的坐标；没有上级骨骼或没有形状时不给 */
    tip: z.tuple([z.number(), z.number(), z.number()]).optional(),
    /** 正在够目标时：改哪个图层，目标点在哪里，goalX、goalY、goalZ 每加 1 走多少，pole 的转动平面 */
    goal: z.strictObject({ layer: PaintLayerId, at: ScreenPoint.nullable(), move: z.tuple([ScreenPoint, ScreenPoint, ScreenPoint]), turn: z.strictObject({ u: ScreenPoint, v: ScreenPoint }) }).optional(),
  })).max(4096),
  hit: z.string().nullable(),
  /** 和请求里的次序相同：部位在这个图层坐标里的矩阵（列优先）；没有这个部位、还没装好时为 null */
  anchors: z.array(z.array(z.number()).length(16).nullable()).max(256).optional(),
  /** 点中的是结构里的哪一格、什么方块状态 */
  block: z.strictObject({ at: GridCell, state: z.string() }).optional(),
  /** 要量的那一格现在的八个角（0 是最小角，下标的三位依次是 x、y、z）；在镜头后面时为 null。图层没画出来时不给 */
  box: z.array(ScreenPoint.nullable()).length(8).optional(),
});
export type Rig = z.infer<typeof RigSchema>;

/** 画面上的一点（写法同 PaintPick）：点中结构时，只取那种方块的贴图 */
export const PaintAtSchema = z.strictObject({ t: z.number(), point: z.tuple([z.number(), z.number()]) });
export type PaintAt = z.infer<typeof PaintAtSchema>;

/** 这个图层现在用的贴图，没有能画的时是空的 */
export const PaintSourceSchema = z.array(PaintImageSchema).max(64);
export type PaintSource = z.infer<typeof PaintSourceSchema>;

/** 动画合成通道。场景和图层只接受文档中的标识，不接受路径或材质代码。 */
const passId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
const passLayers = z.array(passId).min(1).max(1000).refine((ids) => new Set(ids).size === ids.length);
export const RenderPassRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('depth'), scene: passId, near: z.number().min(0).max(999999), far: z.number().min(1).max(1000000) }),
  z.strictObject({ kind: z.literal('normal'), scene: passId }),
  z.strictObject({ kind: z.literal('mask'), scene: passId, layers: passLayers }),
  // 平面特效各自可能位于不同的合成、使用不同的镜头，一次只取一个。
  z.strictObject({ kind: z.literal('fx'), scene: passId.nullable(), layers: passLayers }),
]).refine((p) => p.kind !== 'depth' || p.far - p.near >= 1, 'depth range must span at least one design unit')
  .refine((p) => p.kind !== 'fx' || p.scene !== null || p.layers.length === 1, 'choose a single flat effect');
export type RenderPassRequest = z.infer<typeof RenderPassRequestSchema>;

export const FrameQualitySchema = z.strictObject({
  /** 1 表示没有运动模糊 */
  subframes: z.int().min(1).max(64),
  /** 快门角，度 */
  shutterAngle: z.number().min(0).max(360),
  /** 缺省 realtime */
  render: RenderModeSchema.optional(),
  /** 导出专用。缺省为完整画面。 */
  pass: RenderPassRequestSchema.optional(),
});
export type FrameQuality = z.infer<typeof FrameQualitySchema>;

/** 模板 setup 提供的硬切时刻。再由引擎按实际片长检查上界。 */
export const CameraCutsSchema = z.array(z.number().positive()).max(256_000)
  .refine((cuts) => cuts.every((at, i) => !i || at > cuts[i - 1]!), 'camera cuts must be strictly ordered');

export const OpaqueSchema = z.strictObject({ key: z.string().regex(/^#[0-9a-fA-F]{6}$/) });
export type Opaque = z.infer<typeof OpaqueSchema>;

export const FrameStatsSchema = z.strictObject({ t: z.number(), ms: z.number(), cached: z.boolean().optional(), shaderIssue: shaderIssueSchema.optional(),
  /** 上一次报告以来又装好了一些内容（TemplateInstance.pending）：它们的大小现在才量得到 */
  installed: z.boolean().optional(),
});
export type FrameStats = z.infer<typeof FrameStatsSchema>;

export const ResourceKindSchema = z.enum(['texture', 'sound-meta', 'font', 'raw', 'structure', 'item-model', 'block-model', 'model', 'video']);
export type ResourceKind = z.infer<typeof ResourceKindSchema>;

/** 资源的最大边长 */
export const MAX_TEXTURE_SIZE = 4096;

/** 类型化数组：不限定底层缓冲的类型（ArrayBuffer 或 SharedArrayBuffer 都接受，运行时只认构造函数） */
const typedArray = <T extends ArrayBufferView>(ctor: abstract new (...args: never[]) => T) => z.custom<T>((v) => v instanceof ctor, { message: `expected ${ctor.name}` });

const RgbaImageShape = {
  width: z.int().min(1).max(MAX_TEXTURE_SIZE),
  height: z.int().min(1).max(MAX_TEXTURE_SIZE),
  data: typedArray<Uint8Array>(Uint8Array),
};
const rgbaLengthOk = (p: { width: number; height: number; data: Uint8Array }) => p.data.byteLength === p.width * p.height * 4;
const RGBA_LENGTH_MESSAGE = { message: 'data length must be width * height * 4' };

export const RgbaImageSchema = z.strictObject(RgbaImageShape).refine(rgbaLengthOk, RGBA_LENGTH_MESSAGE);
export type RgbaImage = z.infer<typeof RgbaImageSchema>;

/**
 * 解码好的 RGBA8 贴图（直通 alpha，sRGB 编码，第一行是图像顶部）。
 * mcmeta 是与这张图来自同一层的 `.png.mcmeta` 原文（动画、界面九宫格），引擎自己解析。
 */
export const TexturePayloadSchema = z
  .strictObject({ kind: z.literal('rgba'), ...RgbaImageShape, mcmeta: z.string().max(65_536).optional() })
  .refine(rgbaLengthOk, RGBA_LENGTH_MESSAGE);
export type TexturePayload = z.infer<typeof TexturePayloadSchema>;

/** 定长字形表（BDF 和 Unifont 共用，@allay/assets 的 BitmapFontTables）；oversample 是几个表像素对应一个字体像素 */
const GlyphTableShape = {
  ascent: z.int().min(0).max(64),
  descent: z.int().min(0).max(64),
  oversample: z.union([z.literal(1), z.literal(2)]).optional(),
  codepoints: typedArray<Uint32Array>(Uint32Array),
  metrics: typedArray<Int16Array>(Int16Array),
  offsets: typedArray<Uint32Array>(Uint32Array),
  bits: typedArray<Uint8Array>(Uint8Array),
};
const glyphTableOk = (p: { codepoints: Uint32Array; metrics: Int16Array; offsets: Uint32Array }) => p.metrics.length === p.codepoints.length * 5 && p.offsets.length === p.codepoints.length;
const GLYPH_TABLE_MESSAGE = { message: 'table lengths mismatch' };

/** 资源栈里的字体（原版 font/*.json 展开 reference 之后的 bitmap、space、unihex 提供器，3.9）；unihex 已经读成字形表 */
export const FontProviderPayloadSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('glyphs'), ...GlyphTableShape }).refine(glyphTableOk, GLYPH_TABLE_MESSAGE),
  z.strictObject({
    type: z.literal('bitmap'),
    ascent: z.int().min(-512).max(512),
    height: z.int().min(1).max(512),
    rows: z.array(z.array(z.int().min(0).max(0x10ffff)).max(1024)).max(1024),
    image: RgbaImageSchema,
  }),
  z.strictObject({ type: z.literal('space'), advances: z.array(z.tuple([z.int().min(0).max(0x10ffff), z.number().min(-512).max(512)])).max(65_536) }),
]);
export type FontProviderPayload = z.infer<typeof FontProviderPayloadSchema>;

export const FontPayloadSchema = z.strictObject({
  kind: z.literal('font'),
  providers: z.array(FontProviderPayloadSchema).max(256),
  /** 跳过的提供器（unihex、ttf、缺失的贴图等），供诊断 */
  skipped: z.array(z.string()).max(256),
});
export type FontPayload = z.infer<typeof FontPayloadSchema>;

/** 兜底的 BDF 像素字体和用户导入的 BDF 字体（@allay/assets 的 BitmapFontTables） */
export const BitmapFontPayloadSchema = z.strictObject({ kind: z.literal('bdf'), ...GlyphTableShape }).refine(glyphTableOk, GLYPH_TABLE_MESSAGE);
export type BitmapFontPayload = z.infer<typeof BitmapFontPayloadSchema>;

/** 用户导入的矢量字体和内嵌标题字体（TTF、OTF、WOFF、WOFF2）：原样的字节，由 Worker 用 FontFace 载入、OffscreenCanvas 栅格化 */
export const MAX_VECTOR_FONT_BYTES = 32 * 1024 * 1024;
export const VectorFontPayloadSchema = z.strictObject({
  kind: z.literal('vector'),
  data: typedArray<Uint8Array>(Uint8Array).refine((d) => d.byteLength > 0 && d.byteLength <= MAX_VECTOR_FONT_BYTES, { message: 'font data size out of range' }),
});
export type VectorFontPayload = z.infer<typeof VectorFontPayloadSchema>;

/**
 * 随应用分发的一组矢量字体文件（docs/04-templates.md 4.4“字体”）：每个文件管一段码位（CSS 的 unicode-range）。
 * embedded:sans 用 500 和 600 两档。封面标题共用的 Noto Sans SC 用 900 档。
 */
export const MAX_VECTOR_FONT_SET_BYTES = 64 * 1024 * 1024;
export const VectorFontSetPayloadSchema = z
  .strictObject({
    kind: z.literal('vector-set'),
    faces: z
      .array(
        z.strictObject({
          group: z.enum(['latin', 'cjk']),
          weight: z.union([z.literal(500), z.literal(600), z.literal(900)]),
          unicodeRange: z.string().regex(/^[uU]\+[0-9a-fA-F?]+(-[0-9a-fA-F]+)?(\s*,\s*[uU]\+[0-9a-fA-F?]+(-[0-9a-fA-F]+)?)*$/).max(16_384),
          data: typedArray<Uint8Array>(Uint8Array).refine((d) => d.byteLength > 0 && d.byteLength <= MAX_VECTOR_FONT_BYTES, { message: 'font data size out of range' }),
        }).refine((f) => f.weight !== 900 || f.group === 'cjk', { message: 'weight 900 is reserved for title CJK faces' }),
      )
      .min(1)
      .max(1024),
  })
  .refine((p) => p.faces.reduce((n, f) => n + f.data.byteLength, 0) <= MAX_VECTOR_FONT_SET_BYTES, { message: 'font set too large' });
export type VectorFontSetPayload = z.infer<typeof VectorFontSetPayloadSchema>;

/** 音效事件的全部变体（resolveResource('sound-meta', 事件 ID)）：资源栈里合并后的 sounds.json 展开 event 引用之后 */
export const SoundMetaVariantSchema = z.strictObject({
  file: z.string().min(1).max(256),
  volume: z.number().min(0).max(16),
  pitch: z.number().min(0).max(16),
  weight: z.number().min(0).max(1_000_000),
  attenuation: z.number().min(1).max(1024).optional(),
});
export type SoundMetaVariant = z.infer<typeof SoundMetaVariantSchema>;

export const SoundMetaPayloadSchema = z.strictObject({
  kind: z.literal('sound'),
  variants: z.array(SoundMetaVariantSchema).max(1024),
});
export type SoundMetaPayload = z.infer<typeof SoundMetaPayloadSchema>;

/**
 * 结构（docs/structures.md 5.1）：StructureData 和烘焙好的方块（@allay/assets 的 bakeBlockStates）。
 * 这里只定外形；引擎用 @allay/assets 的 StructureDataSchema、BakedBlocksSchema 再逐项校验（这个包不依赖 assets）
 */
export const StructurePayloadSchema = z.strictObject({ kind: z.literal('structure'), data: z.unknown(), baked: z.array(z.unknown()).max(65_535), warnings: z.array(z.string().max(500)).max(200) });
export type StructurePayload = z.infer<typeof StructurePayloadSchema>;

/**
 * 物品模型（F4，docs/03-assets.md 3.7.1）：宿主按物品定义和模型 JSON 解析好的样子（@allay/assets 的 resolveItemModel）。
 * 这里只定外形；引擎用 @allay/assets 的 ResolvedItemModelSchema 再校验
 */
export const ItemModelPayloadSchema = z.strictObject({ kind: z.literal('item-model'), data: z.unknown() });
export type ItemModelPayload = z.infer<typeof ItemModelPayloadSchema>;
/** 一个方块状态烘焙好的样子（宿主按资源栈烘焙，引擎再按 BakedBlocksSchema 校验）：挂在实体上的方块（哞菇的蘑菇）用 */
export const BlockModelPayloadSchema = z.strictObject({ kind: z.literal('block-model'), data: z.unknown() });
export type BlockModelPayload = z.infer<typeof BlockModelPayloadSchema>;

/** 用户的模型（docs/model-editor.md）：.bbmodel 归一后的 ModelData 和解好的贴图。引擎用 @allay/assets 的 ModelDataSchema 再校验 */
export const ModelPayloadSchema = z.strictObject({ kind: z.literal('model'), data: z.unknown(), images: z.array(z.strictObject(RgbaImageShape).refine(rgbaLengthOk, RGBA_LENGTH_MESSAGE)).max(64) });
export type ModelPayload = z.infer<typeof ModelPayloadSchema>;

/** 视频只传取帧所需的数字，库里的文件名、路径和导入时间都不交给模板。 */
export const VideoPayloadSchema = z.strictObject({
  kind: z.literal('video'),
  width: z.int().positive(),
  height: z.int().positive(),
  fps: z.strictObject({ num: z.int().positive(), den: z.int().positive() }),
  frameCount: z.int().positive(),
});
export type VideoPayload = z.infer<typeof VideoPayloadSchema>;

export const ResourcePayloadSchema = z.union([TexturePayloadSchema, FontPayloadSchema, BitmapFontPayloadSchema, VectorFontPayloadSchema, VectorFontSetPayloadSchema, SoundMetaPayloadSchema, StructurePayloadSchema, ItemModelPayloadSchema, BlockModelPayloadSchema, ModelPayloadSchema, VideoPayloadSchema]);
export type ResourcePayload = z.infer<typeof ResourcePayloadSchema>;

/** 资源栈里的默认字体（resolveResource('font', id)） */
export const DEFAULT_FONT_ID = 'minecraft:default';
/** 系统字体（不经宿主：引擎在 Worker 里用 OffscreenCanvas 的系统字体栈画） */
export const SYSTEM_FONT_ID = 'system:sans';
/** 旧版本的“内置像素字体”（方舟像素字体，2026-11 删除）：读到时当作系统字体 */
export const LEGACY_FALLBACK_FONT_ID = 'allay:fallback';
/**
 * 内嵌 Unifont 的两种模式（docs/04-templates.md 4.4“字体”）。字体文件随应用分发，所有模板共用一份：
 * - 普通模式：资源栈里 minecraft:default 的 bitmap、space 字形优先（Mojangles，资源包改过的照样生效），没有的字形（中文等）用内嵌的 Unifont；
 * - 强制 Unicode 模式：所有字形都用内嵌的 Unifont（游戏里的“强制使用 Unicode 字体”）。
 * 内嵌 Unifont 也没有的字形落到系统字体。
 */
export const EMBEDDED_DEFAULT_FONT_ID = 'embedded:default';
export const EMBEDDED_UNIFORM_FONT_ID = 'embedded:uniform';
/** 宿主一侧取内嵌 Unifont 字形表的资源 ID（resolveResource('font', 它) 返回 kind: 'bdf'、oversample: 2 的表）；不是字体族 */
export const EMBEDDED_UNIFONT_RESOURCE_ID = 'embedded:unifont';
/**
 * 内嵌的无衬线矢量字体族（docs/template-catalog-dungeons.md P-D2）：拉丁字母和数字用 IBM Plex Sans，汉字用 Noto Sans SC，
 * 都是应用界面带的那一份（OFL 1.1）。按输出分辨率抗锯齿栅格化（同用户导入的矢量字体）；两份里都没有的字形落到系统字体。
 * 宿主 resolveResource('font', 它) 返回 kind: 'vector-set'。不是 Unifont 的模式，isEmbeddedFontFamily 不认它
 */
export const EMBEDDED_SANS_FONT_ID = 'embedded:sans';
/** 四个标题字体共用的中文分片。仅供资源通道使用，不是可选的字体族。 */
export const EMBEDDED_COVER_CJK_RESOURCE_ID = 'embedded:cover-cjk';
/** 两个内嵌 Unifont 字体族之一（embedded:sans 不算） */
export function isEmbeddedFontFamily(family: string): boolean {
  return family === EMBEDDED_DEFAULT_FONT_ID || family === EMBEDDED_UNIFORM_FONT_ID;
}

/** 缩略图请求（03-assets.md 3.10）：方块是带面明暗的等轴视角，物品正面平视 */
export const ThumbRequestSchema = z.strictObject({
  kind: z.enum(['block', 'item']),
  id: z.string().min(1).max(256),
  size: z.union([z.literal(64), z.literal(128)]),
  resourceStamp: z.string().max(256),
});
export type ThumbRequest = z.infer<typeof ThumbRequestSchema>;

export const EngineModeSchema = z.enum(['preview', 'export', 'utility']);
export type EngineMode = z.infer<typeof EngineModeSchema>;

export const ResizeSchema = z.tuple([z.int().min(1).max(8192), z.int().min(1).max(8192)]);

