import { z } from 'zod';
import { ExportStartSchema } from './export';
import { CELL_MOTIONS } from './animation/cells';
import { PlaceOptionsShape } from './animation/clips';
import { JOINTS, LIMB_NAMES, OVERLAY_SLOTS } from './animation/roles';
import { ModelSpecSchema } from './animation/model-spec';
import { CreateSkinArgs, SkinWritten, UpdateSkinArgs } from './animation/skin-spec';
import { CreateStructureArgs, GetStructureArgs, StructureContent, StructureItems, StructureWritten, UpdateStructureArgs } from './structure-spec';
import { ALIGNMENTS } from './animation/layer-edit';
import { QUALITY_CODES } from './animation/quality-timeline';
import { SCENE_PRESETS } from './animation/scene3d';
import { SMOOTH_ENDS } from './animation/smooth';
import { MAX_SCRIPT_CHARS, MAX_SCRIPT_PARAMS, SCRIPT_PARAM_KEY_RE } from './animation/script';
import { ANIM_WORKSPACES } from './anim-layout';
import { MAX_MOTIONS, MotionCategorySchema, MotionIdSchema, MotionNameSchema } from './motions';
import { AnimEasingSchema, ANIM_PROPS, LAYER_ID_RE, LOOP_MODES, MAX_ANIMATION_DURATION, MAX_LAYERS } from './animation/schema';

// 本地服务能对动画做的固定操作（docs/code-editing-and-mcp-plan.md 第 10 节）。
// 外部不能指定工程、文件、路径、代码或导出任务编号；动画文档的内容由界面端按 AnimationDocSchema 完整校验。

/** 画面：一次最多几个时刻、最长边、一张编码后最多多少字节（PNG 超过时改用 WebP） */
export const MAX_FRAMES = 6;
export const MAX_FRAME_EDGE = 1024;
/** 高质量渲染一次最多几个时刻；最长边和实时的一样，采样数固定（engine-host/path-trace.ts） */
export const MAX_HIGH_FRAMES = 2;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** 换角度取画面：从哪一面看三维场景 */
export const VIEW_SIDES = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const;
export const ASSET_KINDS = ['block', 'item', 'entity', 'sound', 'font', 'texture', 'structure', 'easing'] as const;
export const MAX_ASSET_PAGE = 200;
/** 质量检查只返回一个小页，不走整份文档和取帧的放宽通道 */
export const MAX_REVIEW_PAGE = 100;
/** 一次 edit_layers 最多几步 */
export const MAX_OPERATIONS = 200;
/** 界面状态里最多列几个选中的图层、关键帧 */
export const MAX_SELECTION = 200;

const empty = z.strictObject({});
const ScriptSetting = z.union([z.number(), z.boolean(), z.string().max(500)]);
/** 脚本里 param() 声明的一个参数和现在的取值 */
const ScriptParamInfo = z.strictObject({ key: z.string().max(32), value: ScriptSetting, default: ScriptSetting, label: z.string().max(500).optional(), min: z.number().optional(), max: z.number().optional(), step: z.number().optional(), options: z.array(z.string().max(500)).max(1000).optional() });
/** 脚本写了哪些图层的哪些属性，log() 说了什么 */
const ScriptRun = { params: z.array(ScriptParamInfo).max(MAX_SCRIPT_PARAMS), controls: z.record(z.string().max(200), z.array(z.string().max(64)).max(200)).optional(), logs: z.array(z.string().max(1000)).max(200).optional() };
const time = z.number().min(0).max(MAX_ANIMATION_DURATION);
const revision = z.int().min(0);
const id = z.string().regex(LAYER_ID_RE);
const fields = z.record(z.string().max(64), z.json());
const prop = z.enum(ANIM_PROPS);
const ids = z.array(id).min(1).max(MAX_OPERATIONS);
/** 一个图层的哪些关键帧：不给属性是全部，不给起止是整条（都是图层自己的时间） */
const keys = { id, props: z.array(prop).min(1).optional(), from: time.optional(), to: time.optional() };
export const Canvas = ExportStartSchema.pick({ width: true, height: true, fps: true });

const slot = z.int().min(1).max(OVERLAY_SLOTS);
const { inPlace: _inPlace, ...OverlayTiming } = PlaceOptionsShape;

export const LayerOperation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), layer: fields, index: z.int().min(0).max(MAX_LAYERS).optional() }),
  z.strictObject({ op: z.literal('update'), id, fields }),
  z.strictObject({ op: z.literal('remove'), id }),
  z.strictObject({ op: z.literal('duplicate'), id }),
  z.strictObject({ op: z.literal('move'), id, index: z.int().min(0).max(MAX_LAYERS) }),
  z.strictObject({ op: z.literal('setKey'), id, prop, t: time, v: z.number(), ease: AnimEasingSchema.optional() }),
  z.strictObject({ op: z.literal('removeKey'), id, prop, t: time }),
  z.strictObject({ op: z.literal('placeClip'), id, clip: id, at: time, ...PlaceOptionsShape }),
  z.strictObject({ op: z.literal('addOverlay'), id, clip: id, at: time, name: z.string().trim().min(1).max(60).optional(), mode: z.enum(['replace', 'add']).optional(), parts: z.array(z.enum(JOINTS)).min(1).optional(), ...OverlayTiming }),
  z.strictObject({ op: z.literal('setOverlay'), id, slot, name: z.string().trim().min(1).max(60).optional(), mode: z.enum(['replace', 'add']).optional(), parts: z.array(z.enum(JOINTS)).min(1).optional(), off: z.boolean().optional(), at: time.optional() }),
  z.strictObject({ op: z.literal('removeOverlay'), id, slot }),
  z.strictObject({ op: z.literal('mergeOverlay'), id, slot }),
  z.strictObject({ op: z.literal('saveClip'), id, name: z.string().trim().min(1).max(60), from: time.optional(), to: time.optional() }),
  z.strictObject({ op: z.literal('setIk'), id, limb: z.enum(LIMB_NAMES).optional(), on: z.boolean().optional(), target: id.nullable().optional(), create: z.string().trim().min(1).max(60).optional(), at: time.optional() }),
  z.strictObject({ op: z.literal('setGaze'), id, on: z.boolean().optional(), target: id.nullable().optional(), create: z.string().trim().min(1).max(60).optional(), at: time.optional(), limit: z.number().min(0).max(180).optional(), body: z.number().min(0).max(1).optional(), delay: z.number().min(0).max(2).optional() }),
  z.strictObject({ op: z.literal('strike'), id, kind: z.enum(['hit', 'death']), at: time }),
  z.strictObject({ op: z.literal('holdLimb'), id, limb: z.enum(LIMB_NAMES), at: time, to: time.optional() }),
  z.strictObject({ op: z.literal('attach'), id, to: id.nullable(), part: z.string().min(1).max(256).optional(), at: time.optional(), split: z.boolean().optional(), snap: z.boolean().optional() }),
  z.strictObject({ op: z.literal('plantFeet'), id, from: time.optional(), to: time.optional() }),
  z.strictObject({ op: z.literal('setLoop'), id, prop, before: z.enum(LOOP_MODES).nullable().optional(), after: z.enum(LOOP_MODES).nullable().optional() }),
  z.strictObject({ op: z.literal('setEase'), ...keys, ease: AnimEasingSchema }),
  z.strictObject({ op: z.literal('smoothKeys'), ...keys, ends: z.enum(SMOOTH_ENDS).optional() }),
  z.strictObject({ op: z.literal('shiftKeys'), ...keys, by: z.number().min(-MAX_ANIMATION_DURATION).max(MAX_ANIMATION_DURATION) }),
  z.strictObject({ op: z.literal('scaleKeys'), ...keys, factor: z.number().positive().max(100), pivot: time.optional() }),
  z.strictObject({ op: z.literal('group'), ids, name: z.string().trim().min(1).max(60).optional(), composite: z.boolean().optional() }),
  z.strictObject({ op: z.literal('ungroup'), id }),
  z.strictObject({ op: z.literal('split'), ids, t: time }),
  z.strictObject({ op: z.literal('align'), ids, to: z.enum(ALIGNMENTS), t: time.optional() }),
  z.strictObject({ op: z.literal('ground'), id, t: time.optional(), path: z.boolean().optional() }),
  z.strictObject({ op: z.literal('blockMotion'), id, motion: z.enum(CELL_MOTIONS), t: time, at: z.tuple([z.int().min(0).max(1023), z.int().min(0).max(1023), z.int().min(0).max(1023)]).optional(), duration: z.number().min(0.1).max(20).optional() }),
  z.strictObject({ op: z.literal('throw'), id, t: time, to: z.union([id, z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)])]), duration: z.number().min(0.05).max(60).optional(), height: z.number().min(0).max(100000).optional() }),
  z.strictObject({ op: z.literal('ride'), id, on: id }),
  z.strictObject({ op: z.literal('scenePreset'), id, preset: z.enum(SCENE_PRESETS), look: z.boolean().optional() }),
]);
export type LayerOperation = z.infer<typeof LayerOperation>;

export const AnimationAction = z.discriminatedUnion('name', [
  z.strictObject({ name: z.literal('get_animation_format'), args: z.strictObject({ layer: z.string().max(32).optional() }) }),
  z.strictObject({ name: z.literal('get_animation'), args: z.strictObject({ outline: z.boolean().optional(), layers: z.array(id).min(1).max(MAX_LAYERS).optional() }) }),
  z.strictObject({ name: z.literal('review_animation'), args: z.strictObject({
    revision: revision.optional(), offset: z.int().nonnegative().optional(), limit: z.int().min(1).max(MAX_REVIEW_PAGE).optional(),
  }) }),
  z.strictObject({
    name: z.literal('create_animation'),
    args: z.strictObject({
      name: z.string().trim().min(1).max(60).optional(), duration: z.number().min(0.1).max(MAX_ANIMATION_DURATION),
      category: z.enum(['overlay', 'transition', 'title']).optional(), canvas: Canvas.optional(),
    }),
  }),
  z.strictObject({ name: z.literal('set_animation'), args: z.strictObject({ revision, animation: fields }) }),
  z.strictObject({ name: z.literal('update_animation'), args: z.strictObject({ revision, changes: fields }) }),
  z.strictObject({ name: z.literal('edit_layers'), args: z.strictObject({ revision, operations: z.array(LayerOperation).min(1).max(MAX_OPERATIONS) }) }),
  z.strictObject({ name: z.literal('get_script_guide'), args: empty }),
  z.strictObject({ name: z.literal('get_script'), args: empty }),
  z.strictObject({ name: z.literal('set_script'), args: z.strictObject({
    revision,
    /** 不写是沿用现在的，null 是去掉脚本 */
    code: z.string().max(MAX_SCRIPT_CHARS).nullable().optional(),
    /** 参数的取值：只改给了的，null 回到默认 */
    values: z.partialRecord(z.string().regex(SCRIPT_PARAM_KEY_RE), ScriptSetting.nullable()).optional(),
    /** 只试跑，不写 */
    dryRun: z.boolean().optional(),
  }) }),
  z.strictObject({ name: z.literal('bake_script'), args: z.strictObject({ revision, tolerance: z.number().min(0.05).max(20).optional() }) }),
  z.strictObject({ name: z.literal('set_canvas'), args: Canvas.extend({ revision }) }),
  z.strictObject({ name: z.literal('create_model'), args: ModelSpecSchema.extend({ revision, name: z.string().trim().min(1).max(60), layer: fields.optional(), insert: z.boolean().optional() }) }),
  z.strictObject({ name: z.literal('update_model'), args: ModelSpecSchema.extend({ revision, id }) }),
  z.strictObject({ name: z.literal('create_skin'), args: CreateSkinArgs }),
  z.strictObject({ name: z.literal('update_skin'), args: UpdateSkinArgs }),
  z.strictObject({ name: z.literal('create_structure'), args: CreateStructureArgs }),
  z.strictObject({ name: z.literal('update_structure'), args: UpdateStructureArgs }),
  z.strictObject({ name: z.literal('get_structure'), args: GetStructureArgs }),
  z.strictObject({ name: z.literal('list_structures'), args: empty }),
  z.strictObject({ name: z.literal('list_motions'), args: z.strictObject({ query: z.string().max(100).optional(), category: MotionCategorySchema.optional() }) }),
  z.strictObject({ name: z.literal('save_motion'), args: z.strictObject({ layer: id, name: MotionNameSchema, category: MotionCategorySchema.optional(), from: time.optional(), to: time.optional() }) }),
  z.strictObject({ name: z.literal('update_motion'), args: z.strictObject({ motion: MotionIdSchema, name: MotionNameSchema.optional(), category: MotionCategorySchema.optional() }) }),
  z.strictObject({
    name: z.literal('list_assets'),
    args: z.strictObject({ kind: z.enum(ASSET_KINDS), query: z.string().max(100).optional(), offset: z.int().min(0).max(100_000).optional(), limit: z.int().min(1).max(MAX_ASSET_PAGE).optional() }),
  }),
  z.strictObject({
    name: z.literal('render_frames'),
    args: z.strictObject({
      times: z.array(time).min(1).max(MAX_FRAMES), maxEdge: z.int().min(64).max(MAX_FRAME_EDGE).optional(),
      background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), motionBlur: z.boolean().optional(),
      /** 缺省是实时画质；high 是路径追踪，画不了时报错，不退回实时画面 */
      quality: z.enum(['realtime', 'high']).optional(),
      /** 换一个角度看三维场景：只影响这几张画面 */
      view: z.strictObject({
        from: z.union([z.enum(VIEW_SIDES), z.strictObject({ yaw: z.number().min(-360).max(360), pitch: z.number().min(-90).max(90) })]),
        target: id.optional(), zoom: z.number().min(0.1).max(20).optional(),
      }).optional(),
    }),
  }),
  z.strictObject({ name: z.literal('cancel_render'), args: empty }),
  z.strictObject({ name: z.literal('seek_preview'), args: z.strictObject({ t: time }) }),
  z.strictObject({ name: z.literal('get_editor_state'), args: empty }),
  z.strictObject({ name: z.literal('select_layers'), args: z.strictObject({ ids: z.array(id).max(MAX_SELECTION), workspace: z.enum(ANIM_WORKSPACES).optional(), t: time.optional() }) }),
  z.strictObject({ name: z.literal('undo_last_edit'), args: z.strictObject({ revision }) }),
  z.strictObject({ name: z.literal('save_animation'), args: empty }),
  z.strictObject({ name: z.literal('start_export'), args: empty }),
  z.strictObject({ name: z.literal('get_export'), args: empty }),
  z.strictObject({ name: z.literal('cancel_export'), args: empty }),
]);
export type AnimationAction = z.infer<typeof AnimationAction>;

/** 授权针对的是确认框里写着名字的那条动画；null 是没有打开动画，只能新建 */
const target = z.string().min(1).max(256).nullable();
export const LocalAnimationRequest = z.strictObject({
  connection: z.uuid(),
  action: z.union([AnimationAction, z.literal('describe'), z.strictObject({ grant: target }), z.literal('revoke')]),
});
export type LocalAnimationRequest = z.infer<typeof LocalAnimationRequest>;

/** 确认框要写的：现在开着的动画（只在主进程和界面之间用，不交给客户端） */
export const AnimationTarget = z.strictObject({ target, title: z.string().max(60).nullable() });
export type AnimationTarget = z.infer<typeof AnimationTarget>;

export const AnimationIssue = z.strictObject({ path: z.string().max(300), message: z.string().max(500) });
export type AnimationIssue = z.infer<typeof AnimationIssue>;
export const ANIMATION_ERRORS = ['inactive', 'busy', 'waiting', 'unavailable', 'invalid', 'conflict', 'unsaved', 'failed', 'tooLarge', 'unsupported', 'timeout'] as const;
const names = z.array(z.string().max(64)).max(64);
export const AssetEntry = z.strictObject({
  id: z.string().max(256), name: z.string().max(300).optional(), nameZh: z.string().max(300).optional(),
  // 以下只有生物有（shared/animation/creatures.ts）
  variants: names.optional(),
  /** 变种太多时不逐个列：每一段各取一个接起来 */
  variantParts: z.array(names).max(4).optional(),
  baby: z.boolean().optional(),
  /** 成年的宽、高、深（格） */
  size: z.array(z.number()).length(3).optional(),
  gait: z.string().max(16).optional(),
  poses: names.optional(), flags: names.optional(), picks: z.record(z.string().max(32), names).optional(), joints: names.optional(), gear: names.optional(),
  humanoid: z.boolean().optional(),
  ik: z.boolean().optional(),
});
export type AssetEntry = z.infer<typeof AssetEntry>;

// 不用 z.base64()：它的正则在几百万字符的画面上回溯太深
const Base64 = z.string().min(4).max(Math.ceil(MAX_IMAGE_BYTES / 3) * 4).refine((v) => v.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(v), 'invalid image data');

const MotionItem = z.strictObject({ motion: MotionIdSchema, name: MotionNameSchema, category: MotionCategorySchema, length: z.number(), moves: z.array(z.string().max(300)).max(80) });

/** 仅含定位和检查结论。修正类别用于说明本地选项，不传修正参数、工程文本或媒体信息。 */
export const AnimationReviewPage = z.strictObject({
  revision, samples: z.int().nonnegative(), sparse: z.boolean(), limited: z.boolean(), skippedScript: z.boolean(),
  partialMedia: z.boolean(), partialGround: z.boolean(), total: z.int().nonnegative(),
  issues: z.array(z.strictObject({
    index: z.int().nonnegative(), code: z.enum(QUALITY_CODES),
    at: time, until: time.optional(), layer: id.optional(), other: id.optional(), sound: id.optional(),
    amount: z.number().optional(), verified: z.boolean(), action: z.enum(['sound', 'plant', 'ground']).optional(),
  })).max(MAX_REVIEW_PAGE),
});

// 每种结果都是固定字段。多出来的字段（路径、任务快照、内部错误）在这里就被拒绝
export const AnimationResult = z.union([
  z.strictObject({ error: z.enum(ANIMATION_ERRORS), issues: z.array(AnimationIssue).max(20).optional(), revision: revision.optional() }),
  AnimationTarget,
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ revision, ids: z.array(id).max(MAX_OPERATIONS).optional(), model: z.string().max(60).optional(), notes: z.array(z.string().max(500)).max(MAX_OPERATIONS).optional() }),
  z.strictObject({ revision, canvas: Canvas, duration: z.number(), unsaved: z.boolean(), codeEditPending: z.boolean(), animation: z.json() }),
  AnimationReviewPage,
  z.strictObject({ format: z.json() }),
  z.strictObject({ guide: z.json() }),
  z.strictObject({ revision, code: z.string().max(MAX_SCRIPT_CHARS).nullable(), status: z.enum(['none', 'running', 'failing', 'waiting']), issues: z.array(z.strictObject({ path: z.string().max(300), message: z.string().max(500) })).max(20).optional(), ...ScriptRun }),
  z.strictObject({ revision, dryRun: z.boolean(), msPerFrame: z.number().optional(), notes: z.array(z.string().max(500)).max(MAX_OPERATIONS).optional(), ...ScriptRun }),
  z.strictObject({ revision, keys: z.int(), bakedLayers: z.int() }),
  SkinWritten,
  StructureWritten,
  StructureItems,
  StructureContent,
  MotionItem,
  z.strictObject({ motions: z.array(MotionItem).max(MAX_MOTIONS) }),
  z.strictObject({ total: z.int(), offset: z.int(), items: z.array(AssetEntry).max(MAX_ASSET_PAGE) }),
  z.strictObject({
    revision, width: z.int(), height: z.int(),
    frames: z.array(z.strictObject({ t: time, mimeType: z.enum(['image/png', 'image/webp']), data: Base64 })).min(1).max(MAX_FRAMES),
    /** 哪些图层缺了素材、没有画 */
    notes: z.array(z.string().max(500)).max(20).optional(),
  }),
  /** 高质量渲染还没画完：progress 是全部画面里完成的比例 */
  z.strictObject({ rendering: z.strictObject({ stage: z.enum(['prepare', 'trace', 'denoise']), progress: z.number().min(0).max(1) }) }),
  z.strictObject({ time }),
  z.strictObject({
    revision, time: z.number(), playing: z.boolean(), workspace: z.enum(ANIM_WORKSPACES), timeline: z.enum(['keys', 'graph', 'clips', 'closed']),
    composition: z.strictObject({ id, time: z.number() }).nullable(),
    selected: z.array(id).max(MAX_SELECTION), selectedCount: z.int(), keys: z.array(z.strictObject({ id, prop, t: z.number() })).max(MAX_SELECTION),
    busy: z.boolean(), canUndo: z.boolean(),
  }),
  z.strictObject({ selectedCount: z.int(), time: z.number() }),
  z.strictObject({ saved: z.boolean(), unsaved: z.boolean() }),
  z.strictObject({ status: z.enum(['preparing', 'rendering', 'muxing', 'done', 'failed', 'canceled']), progress: z.number().min(0).max(1), reason: z.string().max(300).optional() }),
]);
export type AnimationResult = z.infer<typeof AnimationResult>;
