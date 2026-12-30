// 本地连接对当前动画的固定操作（docs/code-editing-and-mcp-plan.md 第 10 节）。
// 授权针对用户在确认框里点过的那一条动画：同一条动画里用户自己改、保存都不撤销，靠修订号防止覆盖；
// 换成别的工程就撤销。没授权时不读工程的任何字段（只有确认框要写的动画名交给主进程，不交给客户端）。
import i18next from 'i18next';
import { AnimationResult, AnimationReviewPage, LocalAnimationRequest, MAX_HIGH_FRAMES, MAX_OPERATIONS, type AnimationAction, type LayerOperation } from '../../shared/local-animation';
import { animationFormat } from '../../shared/animation/format';
import { fieldIssues, type FieldIssue } from '../../shared/animation/issues';
import { StructureIdSchema } from '../../shared/structures';
import { compositionLimitError } from '../../shared/animation/schema';
import { applyLayerOperations } from '../../shared/animation/layer-operations';
import { pngUrl, writeBoxes } from '../../shared/animation/box-model';
import { modelFromSpec } from '../../shared/animation/model-spec';
import { ModelIdSchema } from '../../shared/models';
import { SkinIdSchema } from '@allay/template-sdk';
import { skinValue } from '../../shared/animation/skin-spec';
import { LocalRefs } from '../../shared/animation/local-refs';
import { formulaProblems } from '../../shared/animation/property-links';
import { docDuration, resolveShared } from '../../shared/animation/resolve';
import { AnimationDocShape, migrateAnimation, newAnimationDoc, type AnimationDoc } from '../../shared/animation/schema';
import { viewScene } from '../../shared/animation/view-from';
import { ServicesSchema } from '../../shared/local-services';
import { pendingCode } from '../features/animation/codeText';
import { currentReview, runReview, safeQualityResult } from '../features/animation/qualityReview';
import { easeEval } from '../features/animation/easeEval';
import { clearHistory, isDirty, useProjectStore, withOrigin } from '../stores/projectStore';
import { useTransportStore } from '../stores/transportStore';
import { usePaintSession } from '../features/animation/paintSession';
import { encodePng } from '../features/cover/png';
import { updateLayer } from '../features/animation/commands-edit';
import { canvasOverload, commitDocument, draftRef, sourceFromDoc } from '../features/animation/source';
import { useAnimationUi } from '../features/animation/uiState';
import { exportTaskActive, type getExportTask } from '../features/export/exportTasks';
import { reviewExternalExport } from '../features/export/external';
import { withReviewedSounds } from '../features/export/soundApproval';
import { currentStamp, useResourceStore } from '../stores/resourceStore';
import { useModelTool } from '../features/models/modelTool';
import { madeByClient, replacedByClient, sweepClientModels } from '../features/models/clientModels';
import { clientSkin, dropSkin } from '../features/skins/clientSkins';
import { useSkinLibrary } from '../features/skins/skinLibrary';
import { letGo } from '../features/structure-editor/clientStructures';
import { previewEngine } from '../features/preview/previewEngine';
import { measuredNow, readSockets, withSockets } from '../features/animation/sockets';
import { compositionOf } from '../../shared/animation/limbs';
import { compositionPath, outerForInside } from '../../shared/animation/composition-time';
import type { MeasuredBounds, SocketMatrix } from '../../shared/animation/stage-geometry';
import { saveProject } from '../features/project/actions';
import { recordClientStep, undoClientStep } from '../features/animation/clientEdits';
import { loadStructureForEngine } from '../engine-host/structure-client';
import { groundBlocks, groundStructures, type GroundStructure } from '../../shared/animation/ground';
import { loadGroundBlocks } from '../features/animation/groundBlocks';
import { PRESET_LIGHTS, type PresetLight } from '../../shared/animation/scene3d';
import { usePreviewStore } from '../stores/previewStore';
import { changesEditingLayer, editorState, selectForUser, userBusy, userEditing } from './localEditor';
import { listAssets } from './localAssets';
import { drawFailure, renderHigh, SHADER_ON, stopHigh } from './localTraced';
import type { ExportErrorCode } from '../../shared/export';
import type { HighFrames } from './localFrames';
import { bakeScriptFor, readScript, scriptGate, setScript } from './localScript';
import { scriptGuide } from '../../shared/animation/script-guide';
import { listStructures, readStructure, structureIdsIn, swapStructure, writeStructure } from './localStructures';
import { changeMotion, clientMotionOf, keepMotion, listMotions } from './localMotions';
import { loadMotions } from '../features/animation/motionLibrary';
import { MotionIdSchema } from '../../shared/motions';
import { NOT_MY_SKIN, swapSkin, writeSkin } from './localSkins';
import { defineCommand, dispatch } from './registry';

type Project = ReturnType<typeof useProjectStore.getState>;
type Access = {
  connection: string;
  /** 授权的动画（模板标识）；null 是授权时没有打开动画，只能新建 */
  animation: string | null;
  refs: LocalRefs;
  /** 本连接请用户存过的文件：再存时不用重新选位置 */
  savedHandle?: string | null;
  taskId?: string;
  reviewing?: AbortController;
  checking?: AbortController;
  unsubscribe?: () => void;
};
let access: Access | undefined;
/** 主进程每次确认都分配新编号。确认时看到的工程实例也要一致，避免同句柄的恢复稿继承授权。 */
let grantRequest: { connection: string; epoch: number } | undefined;
/** 客户端请求的保存还没结束（用户可能还在选位置）：这时不接受别的写入，写进文件的和现在的才对得上 */
let saving: { owner: Access; result: Promise<AnimationResult> } | null = null;
/** 保存没结束时怎么答：自己发起的可以接着等，别的连接留下的只能稍后再试 */
const pending = (owner: Access): AnimationResult => ({ error: saving?.owner === owner ? 'waiting' : 'busy' });
/** 等用户选位置最多这么久就先答复：客户端自己的时限通常是一分钟 */
const SAVE_WAIT_MS = 45_000;
/** 留时间给主进程的 60 秒命令时限。即使某一笔素材查询没有返回也能结束调用。 */
const REVIEW_WAIT_MS = 45_000;

const animationId = (p: Project) => (p.template?.animation ? p.template.ref.id : null);
const targetOf = (p: Project) => (p.template?.animation ? `${p.template.ref.id}@${p.handle ?? ''}` : null);
/** 还没打开动画时，新建会离开当前工作区，有没保存的改动就不给授权 */
const grantable = (p: Project) => !exportTaskActive() && (animationId(p) !== null || !isDirty(p));

function release(owner: Access) {
  if (access !== owner) return;
  access = undefined;
  owner.unsubscribe?.();
  owner.reviewing?.abort();
  owner.checking?.abort();
  stopHigh(owner);
  letGo();
  if (owner.taskId) void dispatch('exportTask.cancel', { taskId: owner.taskId }, { source: 'main' }).catch(() => undefined);
}

/** 用户换了工程：除了撤销，还要让主进程的状态（设置页、状态栏）马上跟上 */
function releaseByUser(owner: Access) {
  release(owner);
  const host = typeof window === 'undefined' ? undefined : window.allay?.host;
  void host?.services().then((raw) => {
    for (const s of ServicesSchema.parse(raw)) if (s.status === 'editing') void host.serviceAction(s.id, 'revoke');
  }).catch(() => undefined);
}

function watch(owner: Access) {
  owner.unsubscribe = useProjectStore.subscribe((state, prev) => {
    // 恢复副本可能与原工程的标识、句柄都相同。每次重开都要重新授权，普通保存不改变 epoch。
    const same = state.epoch === prev.epoch && owner.animation !== null && animationId(state) === owner.animation && (state.handle === prev.handle || state.template === prev.template);
    if (!same) releaseByUser(owner);
  });
}

const invalid = (path: string, message: string): AnimationResult => ({ error: 'invalid', issues: [{ path, message }] });
const rejected = (issues: readonly FieldIssue[]): AnimationResult => ({ error: 'invalid', issues: issues.map((i) => ({ path: i.path.slice(0, 300), message: i.message.slice(0, 500) })).slice(0, 20) });
const invoke = (id: string, input?: unknown) => dispatch(id, input, { source: 'main' });

function create(owner: Access, args: Extract<AnimationAction, { name: 'create_animation' }>['args']): AnimationResult {
  if (saving) return pending(owner);
  if (userBusy() || exportTaskActive()) return { error: 'busy' };
  if (isDirty(useProjectStore.getState())) return { error: 'unsaved' };
  // 不走 animNew：它先 await 放弃修改对话框，间隔里撤权或换工程时仍会覆盖工程，且自带示例图层。
  // 这里从校验到 reset 全程同步，中间没有让出事件循环。
  const doc = newAnimationDoc(args.name ?? i18next.t('anim.defaultName'), undefined, { blank: true, duration: args.duration, ...(args.category && { category: args.category }) });
  const template = sourceFromDoc(draftRef(), doc);
  owner.unsubscribe?.();
  useProjectStore.getState().reset({ template, ...(args.canvas && { output: args.canvas }), name: null, handle: null, locale: i18next.language });
  clearHistory();
  // 与 features/animation/commands.ts 的 newAnimation 相同的界面复位：不留在旧合成里、不处于录制状态。
  useTransportStore.getState().setPlaying(false);
  useTransportStore.getState().setTime(0);
  useAnimationUi.setState({ zoom: null, view: 'keys', expanded: {}, inside: null, recording: false });
  useAnimationUi.getState().select({ layer: null, key: null });
  owner.animation = template.ref.id;
  owner.refs = new LocalRefs();
  watch(owner);
  previewEngine.retry();
  return { revision: useProjectStore.getState().revision };
}

const NO_STRUCTURES: ReadonlyMap<string, GroundStructure> = new Map();

/** 这个图层动的是哪个结构里的方块 */
function blocksOf(doc: AnimationDoc, id: string): string[] {
  const { layers } = resolveShared(doc);
  const layer = layers.find((l) => l.id === id);
  const home = layer?.type === 'cell' ? layers.find((l) => l.id === layer.parent) : layer;
  return home?.type === 'structure' && home.structure ? [home.structure] : [];
}

/** 落地要踩的、要动其中一格的结构先读进来：写入本身是同步的 */
async function structuresFor(doc: AnimationDoc, operations: readonly LayerOperation[]): Promise<ReadonlyMap<string, GroundStructure>> {
  const ids = operations.flatMap((op) => (op.op === 'ground' || op.op === 'plantFeet' ? groundStructures(resolveShared(doc), op.id).map((s) => s.structure) : op.op === 'blockMotion' ? blocksOf(doc, op.id) : []));
  const out = new Map<string, GroundStructure>();
  const roles = new Set(operations.flatMap((op) => op.op === 'ground' || op.op === 'plantFeet' ? [op.id] : []));
  await loadGroundBlocks([...roles].flatMap((id) => groundBlocks(resolveShared(doc), id).map((b) => b.state)), out);
  for (const id of new Set(ids)) {
    const structure = await loadStructureForEngine(id);
    if (structure) out.set(id, structure);
  }
  return out;
}

type OperationSockets = Parameters<typeof applyLayerOperations>[2]['sockets'];
/** 挂接要知道部位现在在哪里：按写入前的画面先问引擎。时刻是图层所在合成的 */
async function socketsFor(doc: AnimationDoc, operations: readonly LayerOperation[]): Promise<OperationSockets> {
  const out = new Map<number, { measured: MeasuredBounds; socket: SocketMatrix | null }>();
  for (const [i, op] of operations.entries()) {
    if (op.op !== 'attach' || op.snap) continue;
    const box = compositionOf(doc, op.id);
    const t = op.at ?? 0;
    const outer = outerForInside(box === null ? [] : compositionPath(doc, box), t, docDuration(doc), useProjectStore.getState().output.fps, easeEval, t);
    const { sockets, extra } = await readSockets(doc, outer, op.to && op.part ? { host: op.to, part: op.part } : undefined);
    out.set(i, { measured: withSockets(usePreviewStore.getState().contentBounds, sockets), socket: extra });
  }
  return out;
}

type Write = Extract<AnimationAction, { name: 'set_animation' | 'update_animation' | 'edit_layers' | 'set_canvas' }>;

/** 写入：全程同步，撤销记录才标得上来源，也不会和用户的操作交错 */
function write(owner: Access, project: Project, action: Write, structures = NO_STRUCTURES, sockets?: OperationSockets): AnimationResult {
  const animation = project.template!.animation!;
  if (action.args.revision !== project.revision) return { error: 'conflict', revision: project.revision };
  // 代码视图里有没改完的文本、正在拖动、正在导出：写入会丢掉用户的输入或打乱这一步撤销
  if (saving) return pending(owner);
  if (animation.issues.length > 0 || userEditing() || exportTaskActive()) return { error: 'busy' };
  let ids: string[] | undefined;
  let notes: string[] | undefined;
  if (action.name === 'set_canvas') {
    const { width, height, fps } = action.args;
    project.setOutput({ width, height, fps });
    const over = canvasOverload();
    if (over) notes = [`up to ${over.peak} full-stage compositions are visible at the same time, but this canvas has memory for about ${over.max}; those frames will fail to render. Put characters, structures and models inside a 3D scene, or set from and to so that fewer are visible together`];
  } else {
    let next: unknown;
    if (action.name === 'set_animation') {
      // 先迁移旧版本：格式对不上时分不清文字和引用
      const restored = owner.refs.restore(migrateAnimation(action.args.animation), AnimationDocShape);
      if (restored.issues.length > 0) return rejected(restored.issues);
      next = restored.value;
    } else if (action.name === 'update_animation') {
      const restored = owner.refs.restore(action.args.changes, AnimationDocShape);
      if (restored.issues.length > 0) return rejected(restored.issues);
      const fixed = ['kind', 'formatVersion', 'layers'].find((k) => k in restored.value);
      if (fixed) return invalid(fixed, 'cannot be changed with this tool');
      const doc: Record<string, unknown> = { ...animation.doc };
      for (const [k, v] of Object.entries(restored.value)) {
        if (v === null) delete doc[k];
        else doc[k] = v;
      }
      next = doc;
    } else {
      const edited = applyLayerOperations(animation.doc, action.args.operations, { refs: owner.refs, ease: easeEval, nameOf: (type) => i18next.t(`anim.layerTypes.${type}`), copySuffix: i18next.t('anim.layers.copySuffix'), updateLayer,
        output: project.output, measured: measuredNow(), splitSuffix: i18next.t('anim.layers.splitSuffix'), structures, sockets, motion: clientMotionOf,
        lightNames: Object.fromEntries(PRESET_LIGHTS.map((k) => [k, i18next.t(`anim.scene3d.presetLights.${k}`)])) as Record<PresetLight, string>,
      });
      if (!edited.ok) return rejected(edited.issues);
      next = edited.doc;
      ids = edited.ids.slice(0, MAX_OPERATIONS);
      notes = edited.notes;
      if (edited.ids.length > ids.length) notes = [...(notes ?? []), `ids lists the first ${MAX_OPERATIONS} of ${edited.ids.length} new layers`];
    }
    const refused = scriptGate(animation.doc, next);
    if (refused) return refused;
    if (changesEditingLayer(animation.doc, next)) return { error: 'busy' };
    const error = commitDocument(next);
    if (error === 'too-large') return { error: 'tooLarge' };
    if (error && 'compositions' in error) return invalid('layers', compositionLimitError(error.compositions));
    if (error) return rejected(fieldIssues(error));
  }
  recordClientStep(owner.connection, project);
  const now = useProjectStore.getState();
  // 除以零之类只在某些时刻出现，校验看不出来：写完按帧查一遍，告诉客户端
  if (now.template?.animation) {
    const wrong = formulaProblems(resolveShared(now.template.animation.doc), easeEval, now.output.fps);
    if (wrong.length > 0) notes = [...(notes ?? []), ...wrong.map((w) => `the formula on ${w.layer}.${w.prop} ${w.problem === 'zero' ? 'divides by zero' : 'has no result'} at ${w.t.toFixed(3)} s; the property keeps its own value there`)].slice(0, MAX_OPERATIONS);
  }
  return { revision: now.revision, ...(ids && { ids }), ...(notes && { notes }) };
}

/**
 * 用方块描述做一个模型：存进模型库，再加成图层（或换掉一个模型图层的内容），一步撤销；insert 是 false 时只存，动画不动。
 * 存的时候要等主进程，等完再按修订号写入：这期间用户改过就是 conflict，动画不动
 */
async function buildModel(owner: Access, project: Project, action: Extract<AnimationAction, { name: 'create_model' | 'update_model' }>): Promise<AnimationResult> {
  const { revision, palette, boxes, bones } = action.args;
  if (revision !== project.revision) return { error: 'conflict', revision: project.revision };
  if (saving) return pending(owner);
  if (exportTaskActive()) return { error: 'busy' };
  const doc = project.template!.animation!.doc;
  let name: string;
  let old: string | undefined;
  if (action.name === 'create_model') {
    if (action.args.insert === false && action.args.layer) return invalid('layer', 'cannot be combined with insert false');
    name = action.args.name;
    const fixed = ['type', 'model'].find((k) => action.args.layer && k in action.args.layer);
    if (fixed) return invalid(`layer.${fixed}`, 'is set by this tool');
  } else {
    const { id } = action.args;
    const layer = doc.layers.find((l) => l.id === id);
    if (layer?.type !== 'model') return invalid('id', layer ? 'is not a model layer' : `unknown layer "${id}"`);
    // 用户正在界面上改这个模型
    if (usePaintSession.getState().session?.layer === id || useModelTool.getState().session?.layer === id) return { error: 'busy' };
    name = layer.name;
    old = layer.model;
  }
  const built = modelFromSpec({ boxes, ...(palette && { palette }), ...(bones && { bones }) });
  if ('issues' in built) return rejected(built.issues);
  const { sheet } = built;
  const file = writeBoxes(sheet, name, pngUrl(await encodePng(new Uint8Array(sheet.pixels), sheet.width, sheet.height)));
  const before = (await window.allay.models?.list())?.map((m) => m.id) ?? [];
  const saved = await window.allay.models?.save(name, new TextEncoder().encode(file));
  if (!saved || !('ok' in saved) || !saved.ok) return { error: access === owner ? 'failed' : 'inactive' };
  const { id: made } = saved.model;
  const fresh = madeByClient(made, before, true);
  // 客户端拿不到编号的不留
  const drop = () => {
    if (fresh) replacedByClient(made);
    sweepClientModels();
  };
  if (access !== owner) {
    drop();
    return { error: 'inactive' };
  }
  const model = owner.refs.hide(made, ModelIdSchema);
  if (action.name === 'create_model' && action.args.insert === false) {
    sweepClientModels();
    return { revision: useProjectStore.getState().revision, model };
  }
  const operation = action.name === 'create_model'
    ? { op: 'add' as const, layer: { size: 400, name, ...action.args.layer, type: 'model', model } }
    : { op: 'update' as const, id: action.args.id, fields: { model } };
  const result = withOrigin({ labelKey: action.name === 'create_model' ? 'anim.history.newModel' : 'anim.history.model', source: 'main' }, () =>
    write(owner, useProjectStore.getState(), { name: 'edit_layers', args: { revision, operations: [operation] } }));
  if ('error' in result) {
    drop();
    return result.issues ? { ...result, issues: result.issues.map((i) => ({ ...i, path: i.path.replace(/^operations\.0\./, '') })) } : result;
  }
  // 被换下来的旧版本
  if (old && old !== made) replacedByClient(old);
  sweepClientModels();
  return { ...result, model } as AnimationResult;
}

/**
 * 新建结构只存进结构库，动画不动；改结构是存一份新的，把动画里用到旧的地方换过去，一步撤销。
 * 等主进程期间用户改过动画就是 conflict，动画不动
 */
async function buildStructure(owner: Access, action: Extract<AnimationAction, { name: 'create_structure' | 'update_structure' }>): Promise<AnimationResult> {
  const { revision, structure } = action.name === 'update_structure' ? action.args : { revision: undefined, structure: undefined };
  const stale = (): AnimationResult | null => {
    const now = useProjectStore.getState();
    if (access !== owner) return { error: 'inactive' };
    if (revision !== undefined && revision !== now.revision) return { error: 'conflict', revision: now.revision };
    if (saving) return pending(owner);
    return exportTaskActive() ? { error: 'busy' } : null;
  };
  const refused = stale();
  if (refused) return refused;
  let old: string | undefined;
  if (structure !== undefined) {
    const restored = owner.refs.restore(structure, StructureIdSchema, 'structure');
    if (restored.issues.length > 0) return rejected(restored.issues);
    old = restored.value;
  }
  const saved = await writeStructure(action.args, old);
  if ('issues' in saved) return rejected(saved.issues);
  if ('error' in saved) return access === owner ? saved : { error: 'inactive' };
  const { id, size, solid } = saved;
  let result = stale();
  const now = useProjectStore.getState();
  const doc = now.template?.animation?.doc;
  if (!result && old !== undefined && old !== id && doc && structureIdsIn(doc).includes(old)) {
    const animation = owner.refs.hide(JSON.parse(JSON.stringify(swapStructure(doc, old, id))), AnimationDocShape) as Record<string, never>;
    const written = withOrigin({ labelKey: 'anim.history.structure', source: 'main' }, () => write(owner, now, { name: 'set_animation', args: { revision: now.revision, animation } }));
    if ('error' in written) result = written;
  }
  if (result) {
    letGo(id);
    return result;
  }
  if (old !== undefined && old !== id) letGo(old);
  return { structure: owner.refs.hide(id, StructureIdSchema), size, blocks: solid, ...(revision !== undefined && { revision: useProjectStore.getState().revision }) };
}

/**
 * 新建皮肤只存进皮肤库，动画不动；改皮肤是存一张新的，把动画里用到旧的地方换过去，一步撤销。
 * 等主进程期间用户改过动画就是 conflict，动画不动
 */
async function buildSkin(owner: Access, action: Extract<AnimationAction, { name: 'create_skin' | 'update_skin' }>): Promise<AnimationResult> {
  const { palette, pixels } = action.args;
  const change = action.name === 'update_skin' ? action.args : null;
  const stale = (): AnimationResult | null => {
    const now = useProjectStore.getState();
    if (access !== owner) return { error: 'inactive' };
    if (change && change.revision !== now.revision) return { error: 'conflict', revision: now.revision };
    if (saving) return pending(owner);
    if (exportTaskActive()) return { error: 'busy' };
    // 用户正在画的那个玩家穿着这张
    const painting = usePaintSession.getState().session?.layer;
    const layer = painting && old !== undefined ? now.template?.animation?.doc.layers.find((l) => l.id === painting) : undefined;
    return layer?.type === 'player' && 'id' in layer.skin && layer.skin.id === old ? { error: 'busy' } : null;
  };
  let old: string | undefined;
  if (change) {
    const restored = owner.refs.restore(change.skin, SkinIdSchema, 'skin');
    if (restored.issues.length > 0) return rejected(restored.issues);
    old = restored.value;
    if (clientSkin(old) === undefined) return invalid('skin', NOT_MY_SKIN);
  }
  const refused = stale();
  if (refused) return refused;
  const model = action.args.model ?? (old === undefined ? undefined : clientSkin(old)) ?? 'wide';
  const name = action.name === 'create_skin' ? action.args.name : action.args.name ?? useSkinLibrary.getState().list.find((s) => s.id === old)?.name ?? i18next.t('anim.props.skin');
  const saved = await writeSkin(name, model, { palette, pixels });
  if ('error' in saved) return access === owner ? saved : { error: 'inactive' };
  if ('issues' in saved) return rejected(saved.issues);
  const { id } = saved;
  let result = stale();
  const now = useProjectStore.getState();
  const doc = now.template?.animation?.doc;
  const next = !result && doc && old !== undefined ? swapSkin(doc, old, id, action.args.model) : null;
  if (next) {
    const animation = owner.refs.hide(JSON.parse(JSON.stringify(next)), AnimationDocShape) as Record<string, never>;
    const written = withOrigin({ labelKey: 'anim.history.skin', source: 'main' }, () => write(owner, now, { name: 'set_animation', args: { revision: now.revision, animation } }));
    if ('error' in written) result = written;
  }
  if (result) {
    if (id !== old) dropSkin(id);
    return result;
  }
  if (old !== undefined && old !== id) dropSkin(old);
  return { skin: { ...skinValue(id, model), source: 'user', id: owner.refs.hide(id, SkinIdSchema) }, ...(change && { revision: useProjectStore.getState().revision }) };
}

function read(owner: Access, project: Project, { outline, layers }: Extract<AnimationAction, { name: 'get_animation' }>['args']): AnimationResult {
  const { doc, issues } = project.template!.animation!;
  const missing = layers?.findIndex((id) => !doc.layers.some((l) => l.id === id)) ?? -1;
  if (missing >= 0) return invalid(`layers.${missing}`, 'unknown layer');
  const picked = layers ? doc.layers.filter((l) => layers.includes(l.id)) : doc.layers;
  const shown = outline
    ? picked.map((l) => ({ id: l.id, name: l.name, type: l.type, ...(l.parent !== undefined && { parent: l.parent }), ...(l.from !== undefined && { from: l.from }), ...(l.to !== undefined && { to: l.to }), ...(l.hidden && { hidden: true }) }))
    : picked;
  const { width, height, fps } = project.output;
  const codeEditPending = !!pendingCode() || issues.length > 0;
  return AnimationResult.parse({
    revision: project.revision, canvas: { width, height, fps }, duration: docDuration(doc), unsaved: codeEditPending || isDirty(project), codeEditPending,
    // 经 JSON 去掉值为 undefined 的字段
    animation: owner.refs.hide(JSON.parse(JSON.stringify({ ...doc, layers: shown })), AnimationDocShape),
  });
}

/** 刚写完时预览还在换：等一小会儿，免得客户端反复重试 */
async function previewReady(): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    if (previewEngine.loadedProjectRevision === useProjectStore.getState().revision) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

async function saveFor(owner: Access, project: Project): Promise<AnimationResult> {
  const file = await saveProject(project.handle === null || project.handle !== owner.savedHandle, owner.connection);
  if (access !== owner) return { error: 'inactive' };
  if (file?.current) owner.savedHandle = file.handle;
  // 等待期间用户又改过：文件是开始保存时的那一份，工程仍是未保存
  return { saved: file !== null, unsaved: !!pendingCode() || isDirty(useProjectStore.getState()) };
}

/** 仅检查本次授权的动画。翻页按当前素材重新检查，客户端不能指定路径或提交修正。 */
async function reviewFor(owner: Access, project: Project, doc: AnimationDoc, args: Extract<AnimationAction, { name: 'review_animation' }>['args']): Promise<AnimationResult> {
  if (doc.cover) return { error: 'unavailable' };
  if (args.revision !== undefined && args.revision !== project.revision) return { error: 'conflict', revision: project.revision };
  const busy = () => userBusy() || exportTaskActive() || !!useProjectStore.getState().template?.animation?.issues.length;
  if (owner.checking || busy()) return { error: 'busy' };
  const source = { doc, output: project.output, revision: project.revision, stamp: currentStamp() };
  const ctrl = new AbortController();
  owner.checking = ctrl;
  const stopped = new Promise<null>((resolve) => ctrl.signal.addEventListener('abort', () => resolve(null), { once: true }));
  const deadline = performance.now() + REVIEW_WAIT_MS;
  const timer = setTimeout(() => ctrl.abort(), REVIEW_WAIT_MS);
  const invalidate = () => { if (!currentReview(source)) ctrl.abort('conflict'); };
  const offProject = useProjectStore.subscribe(invalidate);
  const offResources = useResourceStore.subscribe(invalidate);
  const active = () => access === owner && !ctrl.signal.aborted && performance.now() < deadline;
  try {
    const result = await Promise.race([
      runReview(source, { from: 0, to: docDuration(doc) }, active, () => {}).catch(() => null),
      stopped,
    ]);
    if (access !== owner) return { error: 'inactive' };
    if (ctrl.signal.reason === 'conflict' || !currentReview(source)) return { error: 'conflict', revision: useProjectStore.getState().revision };
    if (!active()) return { error: 'timeout' };
    if (busy()) return { error: 'busy' };
    if (!result || !currentReview(result)) return { error: 'failed' };
    return AnimationReviewPage.parse(safeQualityResult(result, args.limit, args.offset));
  } catch {
    return { error: 'failed' };
  } finally {
    clearTimeout(timer);
    offProject();
    offResources();
    ctrl.abort();
    delete owner.checking;
  }
}

async function run({ connection, action }: LocalAnimationRequest): Promise<AnimationResult> {
  const project = useProjectStore.getState();
  if (action === 'describe') {
    grantRequest = undefined;
    if (!grantable(project)) return { error: 'inactive' };
    grantRequest = { connection, epoch: project.epoch };
    return { target: targetOf(project), title: project.template?.animation?.doc.name ?? null };
  }
  if (typeof action === 'object' && 'grant' in action) {
    // 确认框开着的时候换了工程：用户同意的不是现在这一条
    if (grantRequest?.connection !== connection) return { error: 'inactive' };
    const { epoch } = grantRequest;
    grantRequest = undefined;
    if (access || project.epoch !== epoch || !grantable(project) || action.grant !== targetOf(project)) return { error: 'inactive' };
    access = { connection, animation: animationId(project), refs: new LocalRefs() };
    watch(access);
    return { ok: true };
  }
  const owner = access;
  if (!owner || owner.connection !== connection) return { error: 'inactive' };
  if (action === 'revoke') {
    release(owner);
    return { ok: true };
  }
  const held = () => access === owner;
  if (action.name === 'get_animation_format') {
    const format = animationFormat(action.args.layer);
    return format === null ? invalid('layer', 'unknown layer type') : AnimationResult.parse({ format: JSON.parse(JSON.stringify(format)) });
  }
  if (action.name === 'get_script_guide') return AnimationResult.parse({ guide: JSON.parse(JSON.stringify(scriptGuide())) });
  if (action.name === 'create_animation') return create(owner, action.args);
  if (action.name === 'list_assets') {
    const page = await listAssets(action.args);
    return held() ? page : { error: 'inactive' };
  }
  if (action.name === 'create_skin') return buildSkin(owner, action);
  if (action.name === 'create_structure') return buildStructure(owner, action);
  if (action.name === 'get_structure') {
    const restored = owner.refs.restore(action.args.structure, StructureIdSchema, 'structure');
    if (restored.issues.length > 0) return rejected(restored.issues);
    const out = await readStructure(restored.value, action.args);
    if (!held()) return { error: 'inactive' };
    return 'issues' in out ? rejected(out.issues) : { structure: action.args.structure, ...out };
  }
  if (action.name === 'list_structures') {
    const found = await listStructures(project.template?.animation?.doc);
    return held() ? { structures: found.map(({ id, ...s }) => ({ structure: owner.refs.hide(id, StructureIdSchema), ...s })) } : { error: 'inactive' };
  }
  if (action.name === 'list_motions' || action.name === 'update_motion') {
    const out = action.name === 'list_motions' ? await listMotions(action.args) : await changeMotion(action.args);
    return held() ? out : { error: 'inactive' };
  }
  const template = project.template;
  if (!template?.animation) return { error: 'unavailable' };
  switch (action.name) {
    case 'get_animation':
      return read(owner, project, action.args);
    case 'review_animation':
      return reviewFor(owner, project, template.animation.doc, action.args);
    case 'set_animation':
    case 'update_animation':
    case 'set_canvas':
      return write(owner, project, action);
    case 'edit_layers': {
      const { operations } = action.args;
      const library = operations.some((op) => (op.op === 'placeClip' || op.op === 'addOverlay') && MotionIdSchema.safeParse(op.clip).success);
      if (!library && !operations.some((op) => op.op === 'ground' || op.op === 'plantFeet' || op.op === 'attach' || op.op === 'blockMotion')) return write(owner, project, action);
      if (library) await loadMotions();
      const structures = await structuresFor(template.animation.doc, operations);
      const sockets = await socketsFor(template.animation.doc, operations);
      if (!held()) return { error: 'inactive' };
      // 等的时候用户改过就是 conflict；撤销记录的来源要重新标
      return withOrigin({ labelKey: localAnimationCommand.titleKey, source: 'main' }, () => write(owner, useProjectStore.getState(), action, structures, sockets));
    }
    case 'save_motion': {
      const out = await keepMotion(template.animation.doc, action.args);
      return held() ? out : { error: 'inactive' };
    }
    case 'get_script':
      await previewReady();
      return held() ? readScript() : { error: 'inactive' };
    case 'set_script':
    case 'bake_script': {
      if (action.args.revision !== project.revision) return { error: 'conflict', revision: project.revision };
      if (saving) return pending(owner);
      const busy = () => userEditing() || exportTaskActive();
      if (template.animation.issues.length > 0 || busy()) return { error: 'busy' };
      if (action.name === 'set_script') {
        return setScript({ ...project, template }, action.args, held, (doc) =>
          withOrigin({ labelKey: 'anim.history.script', source: 'main' }, () => {
            const now = useProjectStore.getState();
            // 外面那份已经带着真的引用，不经占位还原
            return write(owner, now, { name: 'update_animation', args: { revision: project.revision, changes: { script: doc.script ? (JSON.parse(JSON.stringify(doc.script)) as Record<string, never>) : null } } });
          }));
      }
      return bakeScriptFor(action.args.tolerance, () => held() && !saving && !busy(), held, () => recordClientStep(owner.connection, project));
    }
    case 'get_editor_state':
      return editorState(owner.connection);
    case 'select_layers':
      return exportTaskActive() ? { error: 'busy' } : selectForUser(template.animation.doc, action.args);
    case 'undo_last_edit': {
      if (action.args.revision !== project.revision) return { error: 'conflict', revision: project.revision };
      if (saving) return pending(owner);
      if (userBusy() || exportTaskActive()) return { error: 'busy' };
      return undoClientStep(owner.connection) ? { revision: useProjectStore.getState().revision } : invalid('revision', 'the latest change was not made by this connection, so nothing was undone. Change it back with edit_layers instead');
    }
    case 'create_model':
    case 'update_model':
      return buildModel(owner, project, action);
    case 'update_skin':
      return buildSkin(owner, action);
    case 'update_structure':
      return buildStructure(owner, action);
    case 'render_frames': {
      const duration = docDuration(template.animation.doc);
      const late = action.args.times.findIndex((t) => t > duration);
      if (late >= 0) return invalid(`times.${late}`, 'must not be after the end');
      const { view, quality, ...rest } = action.args;
      const high = quality === 'high';
      if (high && rest.times.length > MAX_HIGH_FRAMES) return invalid('times', `high quality renders at most ${MAX_HIGH_FRAMES} times in one call`);
      if (view && viewScene(template.animation.doc, view.target) === null) return invalid('view.target', view.target === undefined ? 'needs the id of a 3D scene or of a layer in one, because the animation does not have exactly one 3D scene' : 'is not a 3D scene or a layer in one');
      if (exportTaskActive()) return { error: 'busy' };
      if (high && project.shader?.enabled) return SHADER_ON;
      const { renderFrames } = await import('./localFrames');
      const render = async (...more: [] | [HighFrames]): Promise<AnimationResult> => {
        const out = await renderFrames({ ...project, template }, i18next.language, { ...rest, view }, held, ...more);
        if (!out || !held()) return { error: 'inactive' };
        return out === 'too-large' ? { error: 'tooLarge' } : { revision: project.revision, ...out };
      };
      if (!high) return render().catch(drawFailure);
      // 工程一改就是另一次渲染：画出来的总是答复里那个修订号的样子
      const result = await renderHigh(owner, JSON.stringify([project.revision, action.args]), exportTaskActive, (signal, progress) => render({ signal, progress }));
      return held() ? result : { error: 'inactive' };
    }
    case 'cancel_render':
      return stopHigh(owner) ? { ok: true } : { error: 'unavailable' };
    case 'save_animation': {
      // 上一次还在等用户选位置：接着等同一次，不再弹一个窗口
      if (!saving && (pendingCode() || template.animation.issues.length)) return { error: 'busy' };
      saving ??= { owner, result: saveFor(owner, project).finally(() => { saving = null; }) };
      if (saving.owner !== owner) return { error: 'busy' };
      const result = await Promise.race([saving.result, new Promise<AnimationResult>((done) => setTimeout(done, SAVE_WAIT_MS, { error: 'waiting' }))]);
      return held() ? result : { error: 'inactive' };
    }
    case 'get_export':
    case 'cancel_export': {
      if (!owner.taskId) return { error: 'unavailable' };
      const input = { taskId: owner.taskId };
      if (action.name === 'cancel_export') await invoke('exportTask.cancel', input);
      const task = await invoke('exportTask.get', input) as ReturnType<typeof getExportTask>;
      // 不能转发任务快照。它包含路径、文件名和详细错误。
      return task ? { status: task.status, progress: task.progress, ...(task.error && { reason: EXPORT_REASONS[task.error.code] }) } : { error: 'unavailable' };
    }
    case 'seek_preview':
    case 'start_export': {
      if (exportTaskActive()) return { error: 'busy' };
      if (action.name === 'seek_preview' && action.args.t > docDuration(template.animation.doc)) return invalid('t', 'must not be after the end');
      const ready = await previewReady();
      if (!held()) return { error: 'inactive' };
      // 等待期间用户可能自己开始了导出
      if (!ready || exportTaskActive()) return { error: 'busy' };
      if (action.name === 'seek_preview') {
        const transport = useTransportStore.getState();
        transport.setPlaying(false);
        transport.setTime(action.args.t);
        previewEngine.requestRender(action.args.t);
        return { time: useTransportStore.getState().time };
      }
      if (owner.reviewing || userBusy()) return { error: 'busy' };
      const stamp = currentStamp();
      const current = () => {
        const now = useProjectStore.getState();
        return held() && now.revision === project.revision && now.exportSettings === project.exportSettings
          && currentStamp() === stamp && !userBusy() && !exportTaskActive();
      };
      const ctrl = new AbortController();
      owner.reviewing = ctrl;
      // 预检无需外部客户端参与。等待期间撤权、改动工程或本机启动导出都不能继续。
      let reviewedSounds: readonly string[] = [];
      const accepted = await reviewExternalExport(ctrl.signal, current, (events) => { reviewedSounds = events; }).catch(() => false);
      delete owner.reviewing;
      if (!held()) return { error: 'inactive' };
      if (!current()) return { error: 'busy' };
      if (!accepted) return { error: 'unavailable' };
      const task = await withReviewedSounds(reviewedSounds, () => invoke('exportTask.start')) as { taskId: string };
      if (!held()) {
        await invoke('exportTask.cancel', task);
        return { error: 'inactive' };
      }
      owner.taskId = task.taskId;
      return { ok: true };
    }
  }
}

/** 导出失败的原因：只用固定的句子，详细错误里可能有路径 */
const EXPORT_REASONS: Record<ExportErrorCode, string> = {
  'ffmpeg-missing': 'The video encoder is missing or cannot start.',
  'output-not-writable': 'The chosen folder cannot be written to.',
  'disk-full': 'The disk is full.',
  'encoder-unavailable': 'No encoder is available for this format.',
  'ffmpeg-failed': 'The video encoder stopped with an error.',
  'frame-mismatch': 'The frames do not match the export settings.',
  'shader-failed': 'The shader pack failed to load or draw.',
  'render-no-gpu': 'The graphics card of this computer cannot do high quality rendering.',
  'render-out-of-memory': 'The graphics card ran out of memory. A lower resolution or a simpler scene helps.',
  'render-device-lost': 'The graphics card stopped rendering.',
  'asset-failed': 'A model, structure or texture could not be read, so the export was stopped rather than leaving it out.',
  'sound-unavailable': 'Missing audio requires review. Reconnect the audio or confirm the omission in the export dialog.',
  'template-failed': 'The animation failed while drawing a frame.',
  'template-unresponsive': 'A frame took too long and the export was stopped.',
};

export const localAnimationCommand = defineCommand({
  id: 'local.animation', titleKey: 'command.items.localAnimation', effect: 'write', hideInPalette: true,
  input: LocalAnimationRequest, output: AnimationResult, run,
});
