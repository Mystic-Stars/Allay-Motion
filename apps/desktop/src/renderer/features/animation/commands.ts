// 动画工作区的类型化命令（docs/code-editing-and-mcp-plan.md H2；docs/animation-editor.md 第 7 节）。
// 界面按钮、命令面板、将来内置的 agent 或 MCP 调的是同一套命令：入参、返回值都有 zod schema，write 命令进撤销历史。
// MCP 本地连接走 app/localAnimation.ts，和这里共用文档操作的纯函数。
import { ropePart } from '../../../shared/animation/roles';
import { recordingContext } from './commands-edit';
import { EVENT_COMMANDS } from './commands-events';
import { setPropValues } from '../../../shared/animation/params';
import { stageSize } from '../../../shared/animation/stage-geometry';
import { editTime, editDuration } from './composition';
import { Aperture, AppWindow, ArrowSquareOut, ArrowsClockwise, CloudFog, Code, CubeFocus, FileJs, FilmSlate, Plus, Stack, TreeStructure, type Icon } from '@phosphor-icons/react';
import i18next from 'i18next';
import { z } from 'zod';
import { DEFAULT_BAKE_TOLERANCE } from '../../../shared/animation/bake';
import { bakeCurrentScript } from './bakeCurrent';
import { defaultShape } from '../../../shared/animation/path';
import { compositionLimit, compositionPeak, compositionRoom, SCENE_LAYER_TYPES, MAX_ANIMATION_CHARS, MAX_ANIMATION_DURATION, AnimEasingSchema, ANIM_PROPS, isKeyed, LAYER_ID_RE, LAYER_TYPES, LIGHT_KINDS, LayerSchema, newAnimationDoc, parseAnimation, SceneLookSchema, type AnimationDoc, type Layer, type LayerType, isPartLayer } from '../../../shared/animation/schema';
import { ExportStartSchema } from '../../../shared/export';
import { useUiStore } from '../../stores/uiStore';
import { seenAt } from '../../../shared/animation/composition-time';
import { docDuration, resolveDoc, resolveShared, type ResolvedDoc } from '../../../shared/animation/resolve';
import { keyIndexAt, moveKey, propValue, removeKey, setKeyEase, setValueAt } from '../../../shared/animation/edit';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { clearHistory, projectRevision, RevisionConflictError, useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { easeEval } from './easeEval';
import { confirmDiscard } from '../project/actions';
import { askConfirm } from '../project/confirm';
import { keepModels } from '../models/clientModels';
import { keepSkins } from '../skins/clientSkins';
import { keepStructures } from '../structure-editor/clientStructures';
import { previewEngine } from '../preview/previewEngine';
import { currentAnimation, draftRef, editDoc, isAnimationActive, nextLayerId, replaceDoc, setAnimationText, sourceFromDoc } from './source';
import { DEFAULT_TEMPLATE_ID } from '../../templates/catalog';
import { openScript } from './ScriptMark';
import { MAX_SCRIPT_CHARS, SCRIPT_PARAM_KEY_RE } from '../../../shared/animation/script';
import { removeLayer } from '../../../shared/animation/layers';
import { addScene, applyScenePreset, isScene, PRESET_LIGHTS, SCENE_PRESETS, sceneForNew, sceneOf, type PresetLight, type ScenePreset } from '../../../shared/animation/scene3d';
import { applyBlockMotion, CELL_MOTIONS, withCell, type CellMotion } from '../../../shared/animation/cells';
import { CREATURES } from '../../../shared/animation/creatures';
import { seatLayer, throwLayer } from '../../../shared/animation/flight';
import { creatureTitle } from './creatureLabels';
import { blockDisplayName, blockName, isRegisteredBlock } from '../structure-editor/blocks';
import { groundBlocks, groundPath, groundStructures, groundY, type GroundStructure } from '../../../shared/animation/ground';
import { loadGroundBlocks } from './groundBlocks';
import { loadStructureForEngine } from '../../engine-host/structure-client';
import { FX_COLORS, FX_KINDS } from '../../../shared/animation/fx';
import { addWeather, WEATHERS } from '../../../shared/animation/weather';
import { compositionOf } from '../../../shared/animation/limbs';
import { ModelIdSchema } from '../../../shared/models';
import { useAnimationUi } from './uiState';
import { codeWindowAvailable, editCode, openCodeWindow, openExternal } from './codeWindow';

const t = (key: string, vars?: Record<string, unknown>) => i18next.t(key, vars ?? {});

const LayerIdInput = z.string().min(1).max(32);
const PropInput = z.enum(ANIM_PROPS);
const Issues = z.array(z.strictObject({ message: z.string(), path: z.string(), line: z.number().optional(), column: z.number().optional() }));

/** 画面设置写在哪个场景上：选中的、正在里面的，或只有一个时就是它 */
export function lookScene(doc: AnimationDoc) {
  const ui = useAnimationUi.getState();
  const id = sceneForNew(doc, 'light', ui.inside, ui.layer);
  const layer = doc.layers.find((l) => l.id === id);
  return layer?.type === 'group' && !layer.locked ? layer : null;
}

/** 开关场景的几项画面设置：全开着就关掉，否则把缺的按默认值打开 */
const lookPart = (id: string, name: string, parts: readonly ('sky' | 'fog' | 'focus')[], icon: Icon) =>
  defineCommand({
    id,
    titleKey: `anim.commands.${name}`,
    category: 'edit',
    icon,
    effect: 'write',
    undoLabelKey: 'anim.history.scenePreset',
    enabled: () => {
      const doc = isAnimationActive() ? currentAnimation()?.doc : null;
      return !!doc && lookScene(doc) !== null;
    },
    output: z.boolean(),
    run: () => editDoc((doc) => {
      const scene = lookScene(doc);
      if (!scene) return;
      const look: Record<string, unknown> = { ...scene.look };
      const off = parts.every((p) => look[p]);
      for (const p of parts) {
        if (off) delete look[p];
        else look[p] ??= {};
      }
      if (Object.keys(look).length > 0) scene.look = SceneLookSchema.parse(look);
      else delete scene.look;
    }),
  });

/** 新建图层的默认内容（名字按界面语言取一次） */
export function defaultLayer(type: LayerType, id: string): Layer {
  const name = t(`anim.layerTypes.${type}`);
  switch (type) {
    case 'block':
      return LayerSchema.parse({ id, name, type, block: 'minecraft:grass_block', size: 160, props: { rotX: 20, rotY: 45 } });
    case 'item':
      return LayerSchema.parse({ id, name, type, item: 'minecraft:diamond_sword', size: 200, props: {} });
    case 'player':
      return LayerSchema.parse({ id, name, type, skin: { source: 'default', model: 'wide' }, props: {} });
    case 'entity':
      return LayerSchema.parse({ id, name, type, entity: 'minecraft:pig', props: { rotY: -25 } });
    case 'text':
      return LayerSchema.parse({ id, name, type, text: t('anim.defaultText'), size: 8, props: {} });
    case 'rect':
      return LayerSchema.parse({ id, name, type, width: 400, height: 240, props: {} });
    case 'ellipse':
      return LayerSchema.parse({ id, name, type, width: 240, height: 240, props: {} });
    case 'line':
      return LayerSchema.parse({ id, name, type, width: 400, height: 12, props: {} });
    case 'shape':
      return LayerSchema.parse({ id, name, type, points: defaultShape(), props: {} });
    case 'image':
      return LayerSchema.parse({ id, name, type, image: '', width: 256, height: 256, props: {} });
    case 'template':
      return LayerSchema.parse({ id, name, type, template: { id: DEFAULT_TEMPLATE_ID, version: '1.0.0' }, props: {} });
    case 'structure':
      return LayerSchema.parse({ id, name, type, props: { y: -200 } });
    case 'model':
      return LayerSchema.parse({ id, name, type, props: { y: -200, rotY: -25 } });
    case 'bone':
      return LayerSchema.parse({ id, name, type, props: {} });
    case 'cell':
      return LayerSchema.parse({ id, name, type, props: {} });
    case 'light':
      return LayerSchema.parse({ id, name, type, props: { x: -200, y: 300, z: 300 } });
    case 'fx':
      return LayerSchema.parse({ id, name, type, ...FX_COLORS.explosion, props: {} });
    case 'null':
    case 'group':
      return LayerSchema.parse({ id, name, type, props: {} });
    case 'adjust':
      return LayerSchema.parse({ id, name, type, props: { blur: 24 } });
  }
}

const Canvas = ExportStartSchema.pick({ width: true, height: true, fps: true });
const NewComposition = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  duration: z.number().min(0.1).max(MAX_ANIMATION_DURATION).optional(),
  category: z.enum(['overlay', 'transition', 'title']).optional(),
  blank: z.boolean().optional(),
  output: Canvas.optional(),
});

/** 新建一个动画（等于新建工程）：有未保存的改动时先问一句 */
export async function newAnimation({ name = t('anim.defaultName'), output, ...options }: z.infer<typeof NewComposition> = {}): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  const doc = newAnimationDoc(name, t('anim.layerTypes.block'), options);
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), ...(output && { output }), name: doc.name, handle: null, locale: i18next.language });
  clearHistory();
  useTransportStore.getState().setPlaying(false);
  useTransportStore.getState().setTime(0);
  useAnimationUi.setState({ zoom: null, view: 'keys', expanded: {}, inside: null, recording: false });
  useAnimationUi.getState().select({ layer: doc.layers[0]?.id ?? null, key: null });
  previewEngine.retry();
  return true;
}

/**
 * 新图层要占一份整幅合成、而整条动画里有地方已经满了时怎么放（docs/animation-editor.md 6.15）：
 * 此刻还有空位就只在有空位的那一段出现；此刻就是满的，能进三维场景的放进此刻看得见的最上面一个场景，那里不另占。
 * 不用挪或没办法时返回 null（后者照常提交，由校验说明原因）
 */
function fitNew(cur: NonNullable<ReturnType<typeof currentAnimation>>, layer: Layer, inside: string | null): { fields: Partial<Layer>; notice: string } | null {
  // 占用按存着的文档算：cur.doc 的时刻已经换算到打开着的合成
  const { layers } = cur.source.animation!.doc;
  const limit = compositionLimit(useProjectStore.getState().output);
  const added = { ...layer, ...(inside && { parent: inside }) };
  // 和提交时同一条规则：没超过，或者本来就超过、这次没有变多，都照常放
  const peak = compositionPeak([...layers, added]);
  if (peak <= limit || peak <= compositionPeak(layers)) return null;
  const time = useTransportStore.getState().time;
  const room = inside ? null : compositionRoom(layers, time, limit);
  if (room) {
    // 夹到四位小数时往里收，不碰到满的那一段
    const from = room[0] > 0 ? Math.ceil(room[0] * 1e4) / 1e4 : null;
    const to = room[1] < docDuration(cur.doc) ? Math.floor(room[1] * 1e4) / 1e4 : null;
    return { fields: { ...(from !== null && { from }), ...(to !== null && { to }) } as Partial<Layer>, notice: t('anim.notices.fitTime', { max: limit }) };
  }
  if (!SCENE_LAYER_TYPES.includes(layer.type) || layer.type === 'group') return null;
  const doc = resolveDoc(cur.doc);
  const at = seenAt(doc, editTime());
  const scene = doc.layers.findLast((l) => isScene(l) && !l.hidden && (l.parent ?? null) === inside && at >= (l.from ?? 0) && at < (l.to ?? Infinity));
  return scene ? { fields: { parent: scene.id } as Partial<Layer>, notice: t('anim.notices.fitScene', { max: limit, name: scene.name }) } : null;
}

export function addLayer(type: LayerType, patch: Partial<Layer> = {}): string | null {
  let id: string | null = null;
  const cur = currentAnimation();
  const ui = useAnimationUi.getState();
  // 选中了三维场景（或场景里的东西）时加到场景里；灯光只能放在场景里
  const scene = cur ? sceneForNew(cur.doc, type, ui.inside, ui.layer) : null;
  if (type === 'light' && !scene && !patch.parent) {
    notify('error', t('anim.scene3d.lightNeedsScene'));
    return null;
  }
  const fit = cur && !scene && !patch.parent ? fitNew(cur, defaultLayer(type, 'new'), ui.inside) : null;
  const ok = editDoc((doc) => {
    id = nextLayerId(doc, type);
    const parent = scene ?? ui.inside;
    const added = { ...defaultLayer(type, id), ...(parent && { parent }), ...fit?.fields, ...patch, id, type } as Layer;
    // 参考底片放在已有画面下方，与其他图层一样只记一步撤销。
    if (added.type === 'image' && added.referenceOnly) doc.layers.unshift(added);
    else doc.layers.push(added);
  });
  if (!ok || !id) return null;
  if (fit) notify('info', fit.notice);
  useAnimationUi.getState().select({ layer: id, key: null });
  return id;
}

/** 新绳子：选中了能接的图层就接在它身上，粗细跟着它的大小 */
function ropeFields(parent?: string): Partial<Layer> {
  const cur = currentAnimation();
  const ui = useAnimationUi.getState();
  const held = cur?.doc.layers.find((l) => l.id === ui.layer);
  const home = parent ?? (cur && sceneForNew(cur.doc, 'fx', ui.inside, ui.layer)) ?? ui.inside;
  const start = cur && held && held.type !== 'adjust' && !isPartLayer(held.type) && held.id !== home && compositionOf(cur.doc, held.id) === (home ?? null) ? held : null;
  const size = start && (start.type === 'player' || start.type === 'entity' || start.type === 'block') && typeof start.size === 'number' ? { size: start.size } : {};
  return { kind: 'rope', name: t('anim.fx.kinds.rope'), color: '#FFFFFF', props: {}, ...size, ...(start && { start: start.id, ...(ropePart(start) && { startPart: ropePart(start) }) }) } as Partial<Layer>;
}

/** 给模型的一块骨骼加骨骼图层；已经有了就用那一条 */
export function withBoneLayer(doc: AnimationDoc, model: string, bone: string): { doc: AnimationDoc; id: string } {
  const old = doc.layers.find((l) => l.type === 'bone' && l.parent === model && l.bone === bone);
  if (old) return { doc, id: old.id };
  const next = structuredClone(doc);
  const id = nextLayerId(next, 'bone');
  next.layers.push({ ...defaultLayer('bone', id), parent: model, bone, name: bone.trim().slice(0, 60) || t('anim.layerTypes.bone') } as Layer);
  return { doc: next, id };
}

/** 新建三维场景（docs/animation-editor.md 12.2） */
export function newScene({ name = t('anim.scene3d.name'), lights = true }: { name?: string | undefined; lights?: boolean | undefined } = {}): string | null {
  const cur = currentAnimation();
  if (!cur) return null;
  const inside = useAnimationUi.getState().inside;
  // 场景里不能再套场景
  if (inside && isScene(cur.doc.layers.find((l) => l.id === inside))) return null;
  const r = addScene(cur.doc, name, lights ? { ambient: t('anim.scene3d.kinds.ambient'), sun: t('anim.scene3d.kinds.directional') } : null, inside);
  if (!replaceDoc(r.doc)) return null;
  useAnimationUi.getState().select({ layer: r.id, key: null });
  return r.id;
}

/** 给场景放一套灯和画面处理（12.8）。scene 不写时用打开着的、选中的或选中图层所在的场景，整份文档只有一个场景时就用它 */
export function applyPreset(preset: ScenePreset, { scene, look = true }: { scene?: string | undefined; look?: boolean | undefined } = {}): string | null {
  const cur = currentAnimation();
  if (!cur) return null;
  const ui = useAnimationUi.getState();
  const id = scene ?? sceneForNew(cur.doc, 'light', ui.inside, ui.layer) ?? (ui.layer ? sceneOf(cur.doc, ui.layer) : null);
  if (!id) {
    notify('error', t('anim.scene3d.lightNeedsScene'));
    return null;
  }
  const names = Object.fromEntries(PRESET_LIGHTS.map((k) => [k, t(`anim.scene3d.presetLights.${k}`)])) as Record<PresetLight, string>;
  const next = applyScenePreset(cur.doc, id, preset, names, look);
  if (!next || !replaceDoc(next)) return null;
  useAnimationUi.getState().select({ layer: id, key: null });
  return id;
}

/** 角色脚下能踩的结构，按图层取；缓存过的直接给 */
export async function structuresUnder(doc: ResolvedDoc, layer: string): Promise<Map<string, GroundStructure>> {
  const loaded = new Map<string, GroundStructure>();
  await loadGroundBlocks(groundBlocks(doc, layer).map((b) => b.state), loaded);
  for (const s of groundStructures(doc, layer)) {
    const structure = await loadStructureForEngine(s.structure);
    if (structure) loaded.set(s.layer, structure);
  }
  return loaded;
}

/**
 * 把角色放到脚下的结构表面上（12.10）。path 为真时给整段路（自己的显示区间）都写上 y 的关键帧，否则只改当前时刻。
 * 结构要先读进来，所以是异步的：读的时候动画改过就不写。返回写了几个值，放不上去时为 null
 */
export async function groundRole(layer: string, path = false): Promise<number | null> {
  const before = currentAnimation()?.doc;
  if (!before) return null;
  const doc = resolveDoc(before);
  const role = doc.layers.find((l) => l.id === layer);
  const loaded = await structuresUnder(doc, layer);
  if (!role || currentAnimation()?.doc !== before) return null;
  const at = editTime();
  const keys = path ? groundPath(doc, layer, Math.max(0, role.from ?? 0), Math.min(editDuration(before), role.to ?? Infinity), easeEval, loaded) : null;
  const y = path ? null : groundY(doc, layer, at, easeEval, loaded);
  if (!keys && y === null) {
    notify('error', t('contactsFlow.errors.noGround'));
    return null;
  }
  const ok = withOrigin({ labelKey: 'anim.history.ground', source: 'command' }, () =>
    keys ? editDoc((next) => {
      const l = next.layers.find((x) => x.id === layer);
      if (!l) return;
      l.props.y = keys.length > 1 && keys.some((k) => k.v !== keys[0]!.v) ? { keys } : keys[0]!.v;
      if (l.links) delete l.links.y;
    }) : setProp(layer, 'y', Math.round(y! * 100) / 100, at));
  return ok ? (keys?.length ?? 1) : null;
}

/** 图层所在（或就是）的那个结构的 ID；没选结构、不是这类图层时为 null */
export function structureOfLayer(doc: AnimationDoc, layer: string): string | null {
  const { layers } = resolveShared(doc);
  const own = layers.find((l) => l.id === layer);
  const home = own?.type === 'cell' ? layers.find((l) => l.id === own.parent) : own;
  return home?.type === 'structure' && home.structure ? home.structure : null;
}
/** 方块的名字，给新图层用 */
export const blockTitle = (state: string) => {
  const id = state.replace(/\[.*$/, '');
  return (isRegisteredBlock(id) ? blockDisplayName(id, i18next.language) : blockName(id, null, i18next.language.startsWith('zh') ? 'zh-CN' : 'en')).replace(/^.*:/, '');
};

/** 一键打开、关上、隐藏、出现（12.12）。结构要先读进来，读的时候动画改过就不写 */
export async function moveBlock(layer: string, motion: CellMotion): Promise<boolean> {
  const before = currentAnimation()?.doc;
  if (!before) return false;
  const id = structureOfLayer(before, layer);
  const structure = id ? await loadStructureForEngine(id) : null;
  if (currentAnimation()?.doc !== before) return false;
  const moved = applyBlockMotion(before, layer, { motion, t: editTime() }, easeEval, structure?.data ?? null, blockTitle, t('anim.cells.debris'));
  if ('error' in moved) {
    notify('error', t(`anim.cells.errors.${moved.error}`));
    return false;
  }
  return withOrigin({ labelKey: 'anim.history.blockMotion', source: 'command' }, () => replaceDoc(moved.doc));
}

function layerIndex(id: string): number {
  return currentAnimation()?.doc.layers.findIndex((l) => l.id === id) ?? -1;
}

/** 在 t 处设属性值（自动关键帧，见 edit.ts 的 setValueAt） */
export function setProp(layerId: string, prop: (typeof ANIM_PROPS)[number], value: number, at = editTime()): boolean {
  const cur = currentAnimation();
  const next = cur && setPropValues(cur.doc, layerId, { [prop]: value }, at, recordingContext());
  return !!next && replaceDoc(next);
}

/** 在 t 处加（或删）一个关键帧：加的时候取当前插值出来的值 */
export function toggleKey(layerId: string, prop: (typeof ANIM_PROPS)[number], at = editTime()): boolean {
  return editDoc((doc) => {
    const l = doc.layers.find((x) => x.id === layerId);
    if (!l || l.links?.[prop]) return;
    const track = l.props[prop];
    const i = keyIndexAt(track, at);
    if (i >= 0) {
      const next = removeKey(track, i);
      if (next === undefined) delete l.props[prop];
      else l.props[prop] = next;
    } else {
      // 当前插值出来的值（绑定到参数的按参数的默认值算）
      const resolved = resolveDoc(doc).layers.find((x) => x.id === layerId)!;
      const v = propValue(resolved, prop, at, easeEval);
      const keys = isKeyed(track) ? track.keys : [];
      l.props[prop] = { ...(isKeyed(track) && track), keys: [...keys, { t: Math.round(at * 10000) / 10000, v: Math.round(v * 10000) / 10000 }].sort((a, b) => a.t - b.t) };
    }
  });
}

const SetTextInput = z.strictObject({ text: z.string().max(MAX_ANIMATION_CHARS), baseRevision: z.int().optional() });

export const ANIMATION_COMMANDS: AnyCommand[] = [
  defineCommand({
    id: 'animQualityCheck',
    titleKey: 'qaFlow.title',
    category: 'view',
    effect: 'read',
    enabled: () => {
      const animation = useProjectStore.getState().template?.animation;
      return !!animation && !animation.doc.cover;
    },
    run: () => {
      useTransportStore.getState().setPlaying(false);
      useUiStore.getState().openDialog('quality');
    },
  }),
  defineCommand({
    id: 'animOpenDialogue',
    titleKey: 'speechFlow.title',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const animation = useProjectStore.getState().template?.animation;
      return !!animation && !animation.doc.cover;
    },
    run: () => {
      useTransportStore.getState().setPlaying(false);
      useUiStore.getState().openDialog('dialogue');
    },
  }),
  defineCommand({
    id: 'animNewComposition',
    titleKey: 'anim.commands.new',
    shortcut: 'Ctrl+Shift+N',
    category: 'file',
    icon: FilmSlate,
    effect: 'read',
    run: () => useUiStore.getState().openDialog('newAnimation'),
  }),
  defineCommand({
    id: 'animCanvasSettings',
    titleKey: 'anim.commands.canvas',
    category: 'edit',
    effect: 'read',
    enabled: isAnimationActive,
    run: () => useUiStore.getState().openDialog('animationCanvas'),
  }),
  defineCommand({
    id: 'animSetCanvas',
    titleKey: 'anim.commands.canvas',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: Canvas,
    run: (output) => useProjectStore.getState().setOutput(output),
  }),
  defineCommand({
    id: 'animNew',
    hideInPalette: true,
    titleKey: 'anim.commands.new',
    category: 'file',
    icon: FilmSlate,
    effect: 'write',
    undoLabelKey: 'anim.history.new',
    input: NewComposition.optional(),
    output: z.boolean(),
    run: (input) => newAnimation(input),
  }),
  defineCommand({
    id: 'animGet',
    titleKey: 'anim.commands.get',
    effect: 'read',
    hideInPalette: true,
    output: z.strictObject({ text: z.string(), revision: z.int(), valid: z.boolean(), issues: Issues }).nullable(),
    run: () => {
      const cur = currentAnimation();
      return cur ? { text: cur.text, revision: projectRevision(), valid: cur.issues.length === 0, issues: [...cur.issues] } : null;
    },
  }),
  defineCommand({
    id: 'animSetText',
    titleKey: 'anim.commands.setText',
    effect: 'write',
    undoLabelKey: 'anim.history.code',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: SetTextInput,
    output: z.strictObject({ ok: z.boolean(), issues: Issues }),
    run: ({ text, baseRevision }) => {
      if (baseRevision !== undefined && baseRevision !== projectRevision()) throw new RevisionConflictError(baseRevision, projectRevision());
      const issues = setAnimationText(text);
      return { ok: issues.length === 0, issues: [...issues] };
    },
  }),
  defineCommand({
    id: 'animSetScript',
    titleKey: 'anim.commands.setScript',
    effect: 'write',
    undoLabelKey: 'anim.history.script',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 空白的脚本就是没有脚本
    input: z.strictObject({ code: z.string().max(MAX_SCRIPT_CHARS).nullable() }),
    output: z.boolean(),
    run: ({ code }) =>
      editDoc((doc) => {
        if (code === null || code.trim() === '') delete doc.script;
        else doc.script = { ...doc.script, code };
      }),
  }),
  defineCommand({
    id: 'animBakeScript',
    titleKey: 'anim.commands.bakeScript',
    effect: 'write',
    undoLabelKey: 'anim.history.bakeScript',
    hideInPalette: true,
    enabled: isAnimationActive,
    /** 位置的误差上限（设计单位） */
    input: z.strictObject({ tolerance: z.number().min(0.05).max(20).default(DEFAULT_BAKE_TOLERANCE) }),
    output: z.union([z.strictObject({ ok: z.literal(true), keys: z.int(), layers: z.int() }), z.strictObject({ ok: z.literal(false), reason: z.string(), text: z.string() })]),
    run: ({ tolerance }) => bakeCurrentScript(tolerance, { source: 'command' }),
  }),
  defineCommand({
    id: 'animSetScriptValue',
    titleKey: 'anim.commands.setScriptValue',
    effect: 'write',
    undoLabelKey: 'anim.history.scriptValue',
    hideInPalette: true,
    enabled: isAnimationActive,
    // null 是回到脚本里写的默认值
    input: z.strictObject({ key: z.string().regex(SCRIPT_PARAM_KEY_RE), value: z.union([z.number().refine(Number.isFinite), z.boolean(), z.string().max(500)]).nullable() }),
    output: z.boolean(),
    run: ({ key, value }) =>
      editDoc((doc) => {
        if (!doc.script) return;
        const { [key]: _old, ...values } = doc.script.values ?? {};
        if (value !== null) values[key] = value;
        doc.script = { code: doc.script.code, ...(Object.keys(values).length > 0 && { values }) };
      }),
  }),
  defineCommand({
    id: 'animAddLayer',
    titleKey: 'anim.commands.addLayer',
    icon: Plus,
    effect: 'write',
    undoLabelKey: 'anim.history.addLayer',
    hideInPalette: true,
    enabled: isAnimationActive,
    // parent 不写时放进当前打开的合成；选中了三维场景时放进那个场景。light 是灯的种类，只用于灯光图层
    input: z.strictObject({ type: z.enum(LAYER_TYPES), parent: z.string().regex(LAYER_ID_RE).optional(), light: z.enum(LIGHT_KINDS).optional(), entity: z.enum(CREATURES).optional(), fx: z.enum(FX_KINDS).optional() })
      .refine((v) => v.light === undefined || v.type === 'light', 'light needs type "light"').refine((v) => v.entity === undefined || v.type === 'entity', 'entity needs type "entity"').refine((v) => v.fx === undefined || v.type === 'fx', 'fx needs type "fx"'),
    output: z.string().nullable(),
    run: ({ type, parent, light, entity, fx }) => addLayer(type, { ...(fx === 'rope' ? ropeFields(parent) : fx && { kind: fx, name: t(`anim.fx.kinds.${fx}`), ...FX_COLORS[fx] }), ...(parent !== undefined && { parent }), ...(entity !== undefined && { entity, name: creatureTitle(entity) }), ...(light !== undefined && { kind: light, name: t(`anim.scene3d.kinds.${light}`), ...(light === 'directional' && { props: { rotX: 40, rotZ: 30 } }), ...(light === 'ambient' && { props: { intensity: 0.4 } }), ...((light === 'spot' || light === 'area') && { castShadow: true }) }) } as Partial<Layer>),
  }),
  defineCommand({
    id: 'animAddVideo',
    titleKey: 'videoFlow.screen',
    effect: 'write',
    undoLabelKey: 'anim.history.addLayer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ referenceOnly: z.boolean() }),
    output: z.string().nullable(),
    run: ({ referenceOnly }) => {
      const stage = stageSize(useProjectStore.getState().output);
      const scale = Math.min(referenceOnly ? 1 : 0.6, 8000 / Math.max(stage.width, stage.height));
      return addLayer('image', {
        name: t(referenceOnly ? 'videoFlow.reference' : 'videoFlow.screen'), image: '', video: null, referenceOnly,
        width: stage.width * scale, height: stage.height * scale, ...(referenceOnly && { pinned: true }),
      });
    },
  }),
  defineCommand({
    id: 'animAddWeather',
    titleKey: 'anim.commands.weather',
    effect: 'write',
    undoLabelKey: 'anim.history.weather',
    hideInPalette: true,
    enabled: isAnimationActive,
    // parent 不写时放进选中的、打开着的场景；雷暴是一层大雨加一层远处的闪电
    input: z.strictObject({ weather: z.enum(WEATHERS), parent: LayerIdInput.optional() }),
    output: z.string().nullable(),
    run: ({ weather, parent }) => {
      const doc = currentAnimation()?.doc;
      if (!doc) return null;
      const ui = useAnimationUi.getState();
      const r = addWeather(doc, weather, parent ?? sceneForNew(doc, 'fx', ui.inside, ui.layer) ?? ui.inside, { rain: t('anim.fx.kinds.rain'), snow: t('anim.fx.kinds.snow'), lightning: t('anim.fx.kinds.lightning') });
      if (!r || !replaceDoc(r.doc)) return null;
      useAnimationUi.getState().select({ layer: r.id, key: null });
      return r.id;
    },
  }),
  defineCommand({
    id: 'animAddModel',
    titleKey: 'anim.commands.newModel',
    effect: 'write',
    undoLabelKey: 'anim.history.newModel',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 模型库里的一个模型，放成图层；放在哪里同 animAddLayer
    input: z.strictObject({ model: ModelIdSchema, name: z.string().trim().min(1).max(60) }),
    output: z.string().nullable(),
    // 一格 400：起点的方块是半格，和新加的方块、物品图层差不多大
    run: ({ model, name }) => addLayer('model', { model, name, size: 400 } as Partial<Layer>),
  }),
  defineCommand({
    id: 'animAddBone',
    titleKey: 'anim.commands.addBone',
    effect: 'write',
    undoLabelKey: 'anim.history.bone',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 模型图层的一块骨骼，加成它下面的骨骼图层；已经有了就选中那一个
    input: z.strictObject({ layer: LayerIdInput, bone: z.string().min(1).max(256) }),
    output: z.string().nullable(),
    run: ({ layer, bone }) => {
      const doc = currentAnimation()?.doc;
      const model = doc?.layers.find((l) => l.id === layer);
      if (!doc || model?.type !== 'model' || model.locked) return null;
      const { doc: next, id } = withBoneLayer(doc, layer, bone);
      if (next !== doc && !replaceDoc(next)) return null;
      useAnimationUi.getState().select({ layer: id, key: null });
      useAnimationUi.setState((s) => ({ expanded: { ...s.expanded, [id]: true } }));
      return id;
    },
  }),
  defineCommand({
    id: 'animAddCell',
    titleKey: 'anim.commands.addCell',
    effect: 'write',
    undoLabelKey: 'anim.history.cell',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 结构图层的一格，加成它下面的方块格图层；已经有了就选中那一个。state 是那一格的方块状态，用来取名
    input: z.strictObject({ layer: LayerIdInput, at: z.tuple([z.int().min(0).max(1023), z.int().min(0).max(1023), z.int().min(0).max(1023)]), state: z.string().max(4096).optional() }),
    output: z.string().nullable(),
    run: ({ layer, at, state }) => {
      useAnimationUi.setState({ picking: null });
      const doc = currentAnimation()?.doc;
      const home = doc?.layers.find((l) => l.id === layer);
      if (!doc || home?.type !== 'structure' || home.locked) return null;
      if (home.repeat) {
        notify('error', t('anim.cells.errors.repeat'));
        return null;
      }
      const made = withCell(doc, layer, at, state ? blockTitle(state) : t('anim.layerTypes.cell'));
      if (!made || (made.doc !== doc && !replaceDoc(made.doc))) return null;
      useAnimationUi.getState().select({ layer: made.id, key: null });
      useAnimationUi.setState((s) => ({ expanded: { ...s.expanded, [made.id]: true } }));
      return made.id;
    },
  }),
  defineCommand({
    id: 'animPickCell',
    titleKey: 'anim.commands.pickCell',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const { layer } = useAnimationUi.getState();
      return currentAnimation()?.doc.layers.some((l) => l.id === layer && l.type === 'structure' && l.structure !== '' && !l.locked && !l.repeat) === true;
    },
    // 接下来在画面上点一格：给它加方块格图层。再来一次取消
    input: z.strictObject({ layer: LayerIdInput }).optional(),
    output: z.boolean(),
    run: (input) => {
      const { picking, layer: selected } = useAnimationUi.getState();
      const layer = input?.layer ?? selected;
      const on = layer !== null && picking !== layer;
      useAnimationUi.setState({ picking: on ? layer : null });
      return on;
    },
  }),
  defineCommand({
    id: 'animBlockMotion',
    titleKey: 'anim.commands.blockMotion',
    effect: 'write',
    undoLabelKey: 'anim.history.blockMotion',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, motion: z.enum(CELL_MOTIONS) }),
    output: z.boolean(),
    run: ({ layer, motion }) => moveBlock(layer, motion),
  }),
  defineCommand({
    id: 'animThrowLayer',
    titleKey: 'anim.commands.throw',
    effect: 'write',
    undoLabelKey: 'anim.history.throw',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, target: LayerIdInput, duration: z.number().min(0.05).max(60).optional(), height: z.number().min(0).max(100000).optional() }),
    output: z.boolean(),
    run: ({ layer, target, duration, height }) => {
      const doc = currentAnimation()?.doc;
      if (!doc) return false;
      const r = throwLayer(doc, layer, { t: editTime(), to: { layer: target }, duration, height }, easeEval);
      if ('error' in r) {
        notify('error', t(`anim.flight.errors.${r.error}`));
        return false;
      }
      return replaceDoc(r.doc);
    },
  }),
  defineCommand({
    id: 'animRideLayer',
    titleKey: 'anim.commands.ride',
    effect: 'write',
    undoLabelKey: 'anim.history.ride',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, on: LayerIdInput }),
    output: z.boolean(),
    run: ({ layer, on }) => {
      const doc = currentAnimation()?.doc;
      if (!doc) return false;
      const r = seatLayer(doc, layer, on);
      if ('error' in r) {
        notify('error', t(`anim.flight.errors.${r.error}`));
        return false;
      }
      return replaceDoc(r.doc);
    },
  }),
  defineCommand({
    id: 'animPoseModel',
    titleKey: 'anim.commands.poseModel',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const { layer } = useAnimationUi.getState();
      return currentAnimation()?.doc.layers.some((l) => l.id === layer && l.type === 'model' && l.model !== '' && !l.locked) === true;
    },
    // 选中模型，在画面上显示它的骨骼（docs/model-editor.md“骨骼动作”）
    input: z.strictObject({ layer: LayerIdInput }).optional(),
    output: z.boolean(),
    run: (input) => {
      const layer = input?.layer ?? useAnimationUi.getState().layer;
      if (!currentAnimation()?.doc.layers.some((l) => l.id === layer && l.type === 'model' && l.model !== '' && !l.locked)) return false;
      useAnimationUi.getState().selectLayers([layer!]);
      useAnimationUi.setState({ pose: { layer: layer!, bone: null } });
      return true;
    },
  }),
  defineCommand({
    id: 'animAddScene',
    titleKey: 'anim.commands.addScene',
    category: 'edit',
    icon: CubeFocus,
    effect: 'write',
    undoLabelKey: 'anim.history.addLayer',
    enabled: isAnimationActive,
    // lights 缺省 true：带一盏环境光和一盏投影子的平行光
    input: z.strictObject({ name: z.string().trim().min(1).max(60).optional(), lights: z.boolean().optional() }).optional(),
    output: z.string().nullable(),
    run: (input) => newScene(input),
  }),
  ...EVENT_COMMANDS,
  lookPart('animToggleSkyFog', 'skyFog', ['sky', 'fog'], CloudFog),
  lookPart('animToggleFocus', 'focus', ['focus'], Aperture),
  defineCommand({
    id: 'animApplyScenePreset',
    titleKey: 'anim.commands.scenePreset',
    effect: 'write',
    undoLabelKey: 'anim.history.scenePreset',
    hideInPalette: true,
    enabled: isAnimationActive,
    // look 缺省 true：连同天空、雾、景深这些一起设；false 时只换灯
    input: z.strictObject({ preset: z.enum(SCENE_PRESETS), scene: LayerIdInput.optional(), look: z.boolean().optional() }),
    output: z.string().nullable(),
    run: ({ preset, ...options }) => applyPreset(preset, options),
  }),
  defineCommand({
    id: 'animGroundLayer',
    titleKey: 'anim.commands.ground',
    effect: 'write',
    undoLabelKey: 'anim.history.ground',
    hideInPalette: true,
    enabled: isAnimationActive,
    // path 缺省 false：只改当前时刻；true 时整段路都贴着地面走
    input: z.strictObject({ layer: LayerIdInput, path: z.boolean().optional() }),
    output: z.number().nullable(),
    run: ({ layer, path }) => groundRole(layer, path),
  }),
  defineCommand({
    id: 'animRemoveLayer',
    titleKey: 'anim.commands.removeLayer',
    effect: 'write',
    undoLabelKey: 'anim.history.removeLayer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput }),
    output: z.boolean(),
    run: ({ layer }) => {
      if (layerIndex(layer) < 0) return false;
      // 子图层改挂到被删图层的父级（layers.ts 的 removeLayer）
      const cur = currentAnimation();
      const next = cur ? removeLayer(cur.doc, layer) : null;
      return !!next && replaceDoc(next);
    },
  }),
  defineCommand({
    id: 'animSetKeyframe',
    titleKey: 'anim.commands.setKeyframe',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, prop: PropInput, t: z.number().min(0).max(MAX_ANIMATION_DURATION), v: z.number().refine(Number.isFinite), ease: AnimEasingSchema.optional() }),
    output: z.boolean(),
    run: ({ layer, prop, t: at, v, ease }) =>
      editDoc((doc) => {
        const l = doc.layers.find((x) => x.id === layer);
        if (!l) throw new Error(`unknown layer ${layer}`);
        if (l.links?.[prop]) return;
        const track = l.props[prop];
        // 命令总是落成关键帧（常量轨道先变成一个关键帧）
        const keyed = isKeyed(track) ? track : { keys: [{ t: at, v }] };
        let next = setValueAt(keyed, at, v);
        if (ease !== undefined) next = setKeyEase(next, keyIndexAt(next, at), ease) ?? next;
        l.props[prop] = next;
      }),
  }),
  defineCommand({
    id: 'animRemoveKeyframe',
    titleKey: 'anim.commands.removeKeyframe',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, prop: PropInput, t: z.number().min(0).max(MAX_ANIMATION_DURATION) }),
    output: z.boolean(),
    run: ({ layer, prop, t: at }) =>
      editDoc((doc) => {
        const l = doc.layers.find((x) => x.id === layer);
        if (!l || l.links?.[prop]) return;
        const next = removeKey(l.props[prop], keyIndexAt(l.props[prop], at));
        if (next === undefined) delete l.props[prop];
        else l.props[prop] = next;
      }),
  }),
  defineCommand({
    id: 'animMoveKeyframe',
    titleKey: 'anim.commands.moveKeyframe',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerIdInput, prop: PropInput, from: z.number().min(0).max(MAX_ANIMATION_DURATION), to: z.number().min(0).max(MAX_ANIMATION_DURATION) }),
    output: z.boolean(),
    run: ({ layer, prop, from, to }) => {
      let moved = false;
      const ok = editDoc((doc) => {
        const l = doc.layers.find((x) => x.id === layer);
        if (!l || l.links?.[prop]) return;
        const next = moveKey(l.props[prop], keyIndexAt(l.props[prop], from), to, editDuration(doc));
        if (next) {
          l.props[prop] = next;
          moved = true;
        }
      });
      return ok && moved;
    },
  }),
  defineCommand({
    id: 'animConvertToTemplate',
    titleKey: 'anim.commands.convert',
    category: 'templates',
    icon: TreeStructure,
    effect: 'write',
    enabled: () => {
      const cur = currentAnimation();
      return !!cur && cur.issues.length === 0;
    },
    output: z.strictObject({ id: z.string(), version: z.string() }).nullable(),
    run: () => convertToTemplate(),
  }),
  defineCommand({
    id: 'animEditTemplate',
    titleKey: 'anim.commands.editTemplate',
    category: 'templates',
    icon: FilmSlate,
    effect: 'write',
    // 用户模板（不传时是当前模板）里有 animation.json 才能打开
    input: z.strictObject({ id: z.string().min(1).max(128), version: z.string().min(1).max(64) }).optional(),
    // 可用条件看当前模板（菜单、命令面板里）；传了 ref 时 run 自己检查
    enabled: () => {
      const tpl = useProjectStore.getState().template;
      return !!tpl && !tpl.animation && useTemplateStore.getState().entries.some((e) => e.id === tpl.ref.id && e.version === tpl.ref.version && e.source === 'user' && e.kind === 'script');
    },
    output: z.boolean(),
    run: (input) => editTemplateAnimation(input ?? useProjectStore.getState().template!.ref),
  }),
  defineCommand({
    id: 'animUpdateTemplate',
    titleKey: 'anim.commands.updateTemplate',
    category: 'templates',
    icon: ArrowsClockwise,
    effect: 'write',
    enabled: () => {
      const cur = currentAnimation();
      return !!cur && cur.issues.length === 0 && !!cur.origin;
    },
    output: z.boolean(),
    run: () => updateOriginTemplate(),
  }),
  defineCommand({
    id: 'animEditCode',
    titleKey: 'anim.commands.editCode',
    category: 'view',
    icon: Code,
    effect: 'read',
    enabled: isAnimationActive,
    run: () => editCode(),
  }),
  defineCommand({
    id: 'animOpenCodeWindow',
    titleKey: 'anim.commands.openCodeWindow',
    category: 'view',
    icon: AppWindow,
    effect: 'read',
    enabled: () => isAnimationActive() && codeWindowAvailable(),
    run: () => openCodeWindow(),
  }),
  defineCommand({
    id: 'animOpenExternal',
    titleKey: 'anim.commands.openExternal',
    category: 'view',
    icon: ArrowSquareOut,
    effect: 'read',
    enabled: isAnimationActive,
    output: z.boolean(),
    run: () => openExternal(),
  }),
  defineCommand({
    id: 'animToggleCode',
    titleKey: 'anim.commands.toggleCode',
    category: 'view',
    icon: Stack,
    effect: 'read',
    enabled: isAnimationActive,
    run: () => useAnimationUi.getState().setCodeOpen(!useAnimationUi.getState().codeOpen),
  }),
  defineCommand({
    id: 'animOpenScript',
    titleKey: 'anim.commands.openScript',
    category: 'view',
    icon: FileJs,
    effect: 'read',
    enabled: isAnimationActive,
    run: openScript,
  }),
];

/**
 * 重新打开转出来的模板继续编辑（第 10 项）：读模板里的 animation.json，新开一个动画（等于新建工程），记下它来自哪个模板。
 * template.js 在外部被改过（和 animation.json 生成的不一样）时先问：之后“更新原模板”会覆盖那些改动
 */
export async function editTemplateAnimation(ref: { id: string; version: string }): Promise<boolean> {
  const r = await window.allay.templates.readAnimation(ref.id, ref.version);
  if (!r.ok) {
    notify('error', t(r.error === 'not-found' ? 'anim.errors.noAnimationFile' : 'anim.errors.readAnimation', { reason: r.detail ?? r.error }));
    return false;
  }
  if (!r.inSync && !(await askConfirm({ title: t('anim.edited.title'), body: t('anim.edited.body'), confirm: t('anim.edited.confirm') }))) return false;
  const parsed = parseAnimation(r.text);
  if (!parsed.ok) return false;
  if (!(await confirmDiscard())) return false;
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), parsed.doc, r.text, [], ref), name: null, handle: null, locale: i18next.language });
  clearHistory();
  useTransportStore.getState().setTime(0);
  useAnimationUi.getState().select({ layer: parsed.doc.layers[0]?.id ?? null, key: null });
  previewEngine.retry();
  return true;
}

/** 用编辑过的动画更新原来那个用户模板（id、版本不变；用到它的预设、工程照常能用） */
export async function updateOriginTemplate(): Promise<boolean> {
  const cur = currentAnimation();
  if (!cur?.origin || cur.issues.length > 0) return false;
  keepStructures();
  keepSkins();
  const r = await window.allay.templates.updateFromAnimation({ id: cur.origin.id, version: cur.origin.version, text: cur.text });
  if (!r.ok) {
    notify('error', t('anim.errors.convert', { reason: r.detail ?? r.error }));
    return false;
  }
  await useTemplateStore.getState().refresh();
  // 封面另存的版本只随工程保存，不能标记为已全部写进模板。
  if (!cur.doc.cover?.versions?.length) useProjectStore.getState().markKept(cur.text);
  notify('info', t('anim.updated', { name: cur.doc.name }));
  return true;
}

/** 手动转为模板（docs/animation-editor.md 5.3）：主进程生成一个标准的用户模板目录，模板库里就有了 */
export async function convertToTemplate(): Promise<{ id: string; version: string } | null> {
  const cur = currentAnimation();
  if (!cur || cur.issues.length > 0) return null;
  keepModels();
  keepStructures();
  keepSkins();
  const assets = cur.source.assets;
  const r = await window.allay.templates.createFromAnimation({ text: cur.text, ...(assets && 'id' in assets && { assetSource: assets }) });
  if (!r.ok) {
    notify('error', t('anim.errors.convert', { reason: r.detail ?? r.error }));
    return null;
  }
  await useTemplateStore.getState().refresh();
  if (!cur.doc.cover?.versions?.length) useProjectStore.getState().markKept(cur.text);
  notify('info', t('anim.converted', { name: cur.doc.name }));
  return { id: r.entry.id, version: r.entry.version };
}
