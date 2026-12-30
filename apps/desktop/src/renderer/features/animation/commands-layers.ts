// 图层的类型化命令（docs/animation-editor.md 4.3）：隐藏 / 独显 / 锁定、重命名、复制、成组 / 解组、父级、排序、可见区间。
// 都只接受明确的图层 id；另有几条带快捷键的命令作用于当前选中的图层（复制 Ctrl+D、成组 Ctrl+G、解组 Ctrl+Shift+G）。
import { compositionPath } from '../../../shared/animation/composition-time';
import { editTime, editDuration } from './composition';
import i18next from 'i18next';
import { z } from 'zod';
import { SkinValueSchema, USER_TEXTURE_RE } from '@allay/template-sdk';
import { duplicateLayers, groupLayers, moveLayer, moveLayerRelative, renameLayer, setLayerFlags, setLayerInterval, setParent, ungroup } from '../../../shared/animation/layers';
import { recordingContext } from './commands-edit';
import { toLocalTime } from '../../../shared/animation/composition-time';
import { ALIGNMENTS, alignLayers, selectedRoots, splitLayers, trimLayers } from '../../../shared/animation/layer-edit';
import { useTransportStore } from '../../stores/transportStore';
import { useProjectStore } from '../../stores/projectStore';
import { easeEval } from './easeEval';
import { canFace } from '../../../shared/animation/facing';
import { setLayerRepeat } from '../../../shared/animation/repeat';
import { MAX_ANIMATION_DURATION, MAX_LAYERS, LAYER_ID_RE, isKeyed, type AnimationDoc } from '../../../shared/animation/schema';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { resolveDoc } from '../../../shared/animation/resolve';
import { attachLayer } from '../../../shared/animation/attach';
import { measuredNow, withSockets } from './sockets';
import { viewed } from './stageTools';
import { usePreviewStore } from '../../stores/previewStore';
import { currentAnimation, isAnimationActive, replaceDoc } from './source';
import { ModelIdSchema } from '../../../shared/models';
import { newModel, startPaint, texturedContent } from './paintSession';
import { useAnimationUi } from './uiState';
import { editSelectedSound, hasSelectedSound } from './audioSelection';

const LayerId = z.string().regex(LAYER_ID_RE);
const Matrix = z.array(z.number()).length(16);
/** 挂接自己的说法；别的沿用拆分、对齐的 */
const ATTACH_OWN = new Set<string>(['layer', 'host', 'part', 'locked', 'unready', 'projection', 'bound', 'linked']);
const LayerIds = z.array(LayerId).min(1).max(MAX_LAYERS);

function apply(fn: (doc: AnimationDoc) => AnimationDoc | null): boolean {
  const cur = currentAnimation();
  const next = cur ? fn(cur.doc) : null;
  return !!next && replaceDoc(next);
}

const selectedLayers = () => useAnimationUi.getState().layers;
const hasLayers = () => isAnimationActive() && selectedLayers().length > 0;

export function duplicateSelected(ids = selectedLayers()): string[] | null {
  const cur = currentAnimation();
  if (!cur || ids.length === 0) return null;
  const r = duplicateLayers(cur.doc, ids, i18next.t('anim.layers.copySuffix'));
  if (!r || !replaceDoc(r.doc)) return null;
  useAnimationUi.getState().selectLayers(r.ids);
  return r.ids;
}

export function groupSelected(ids = selectedLayers(), composite = false): string | null {
  const cur = currentAnimation();
  if (!cur || ids.length === 0) return null;
  let name = i18next.t('anim.layerTypes.group');
  if (composite) {
    const used = new Set(cur.doc.layers.map((l) => l.name));
    for (let number = 1; number <= used.size + 1; number++) {
      name = i18next.t('anim.composition.precompName', { number });
      if (!used.has(name)) break;
    }
  }
  const r = groupLayers(cur.doc, ids, name, composite);
  if (!r || !replaceDoc(r.doc)) {
    if (composite) notify('error', i18next.t('anim.layerEdit.precomposeFailed'));
    return null;
  }
  useAnimationUi.getState().selectLayers([r.id]);
  return r.id;
}

export function ungroupLayer(id: string): boolean {
  const cur = currentAnimation();
  const g = cur?.doc.layers.find((l) => l.id === id);
  if (!cur || !g || g.type !== 'group') return false;
  const next = ungroup(cur.doc, id);
  if (!next) {
    notify('error', i18next.t('anim.layers.ungroupHasTransform'));
    return false;
  }
  return replaceDoc(next);
}

function editSelection(action: 'from' | 'to' | 'split' | (typeof ALIGNMENTS)[number]): boolean {
  const cur = currentAnimation();
  if (!cur) return false;
  const ids = selectedLayers();
  const t = editTime();
  const result = action === 'split'
    ? splitLayers(cur.doc, ids, t, i18next.t('anim.layers.splitSuffix'), editDuration(cur.doc))
    : action === 'from' || action === 'to'
      ? trimLayers(cur.doc, ids, action, t, editDuration(cur.doc))
      : alignLayers(cur.doc, ids, action, t, useProjectStore.getState().output, easeEval, { raw: viewed(cur.source.animation!.doc), outer: useTransportStore.getState().time, measured: measuredNow() }, recordingContext());
  if ('error' in result) {
    notify('error', i18next.t(`anim.layerEdit.${result.error}`));
    return false;
  }
  if (!replaceDoc(result.doc)) return false;
  if (action === 'split') useAnimationUi.getState().selectLayers(result.ids);
  return true;
}

/** 选中的图层各自对齐到画面中心，一步撤销；有一层做不到就整次不改 */
function centerInFrame(): boolean {
  const cur = currentAnimation();
  if (!cur) return false;
  const time = editTime();
  let doc = cur.doc;
  let raw = cur.source.animation!.doc;
  for (const layer of selectedRoots(doc, selectedLayers())) {
    for (const axis of ['centerX', 'centerY'] as const) {
      const r = alignLayers(doc, [layer.id], axis, time, useProjectStore.getState().output, easeEval, { raw: viewed(raw), outer: useTransportStore.getState().time, measured: measuredNow() }, recordingContext());
      if ('error' in r) {
        notify('error', i18next.t(`anim.layerEdit.${r.error}`));
        return false;
      }
      doc = r.doc;
      raw = toLocalTime(doc, raw, useAnimationUi.getState().inside);
    }
  }
  return doc !== cur.doc && replaceDoc(doc);
}

function selectedComposition() {
  const { layer, inside } = useAnimationUi.getState();
  const doc = currentAnimation()?.doc;
  if (!doc || !layer || layer === inside) return null;
  const path = compositionPath(doc, layer);
  return path.at(-1)?.id === layer && (!inside || path.some((g) => g.id === inside)) ? layer : null;
}

export const LAYER_COMMANDS: AnyCommand[] = [
  defineCommand({
    id: 'animEnterComposition',
    titleKey: 'anim.commands.enterComposition',
    category: 'edit',
    effect: 'read',
    enabled: () => !!selectedComposition(),
    run: () => useAnimationUi.getState().setInside(selectedComposition()),
  }),
  defineCommand({
    id: 'animExitComposition',
    titleKey: 'anim.commands.exitComposition',
    category: 'edit',
    effect: 'read',
    enabled: () => isAnimationActive() && !!useAnimationUi.getState().inside,
    run: () => {
      const ui = useAnimationUi.getState();
      const doc = currentAnimation()?.doc;
      if (doc) ui.setInside(compositionPath(doc, ui.inside).at(-2)?.id ?? null);
    },
  }),
  ...([
    ['animTrimIn', 'from', 'Alt+['],
    ['animTrimOut', 'to', 'Alt+]'],
    ['animSplitSelection', 'split', 'Ctrl+Shift+D'],
  ] as const).map(([id, action, shortcut]) => defineCommand({
    id,
    titleKey: action === 'split' ? 'audioEdit.splitSelection' : `anim.layerEdit.${action}`,
    shortcut,
    category: 'edit',
    effect: 'write',
    enabled: () => hasLayers() || (action === 'split' && hasSelectedSound()),
    output: z.boolean(),
    run: () => action === 'split' && hasSelectedSound() ? editSelectedSound('split') : editSelection(action),
  })),
  defineCommand({
    id: 'animAlignLayers',
    titleKey: 'anim.layerEdit.align',
    category: 'edit',
    effect: 'write',
    hideInPalette: true,
    enabled: hasLayers,
    input: z.strictObject({ alignment: z.enum(ALIGNMENTS) }),
    output: z.boolean(),
    run: ({ alignment }) => editSelection(alignment),
  }),
  defineCommand({
    id: 'animCenterInFrame',
    titleKey: 'anim.layerEdit.center',
    category: 'edit',
    effect: 'write',
    enabled: hasLayers,
    output: z.boolean(),
    run: centerInFrame,
  }),
  defineCommand({
    id: 'animSetLayerFlags',
    titleKey: 'anim.commands.setLayerFlags',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, hidden: z.boolean().optional(), solo: z.boolean().optional(), locked: z.boolean().optional() }),
    output: z.boolean(),
    run: ({ layer, ...flags }) => apply((doc) => setLayerFlags(doc, layer, flags)),
  }),
  defineCommand({
    id: 'animEditSkin',
    titleKey: 'anim.commands.editSkin',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const { layer } = useAnimationUi.getState();
      return currentAnimation()?.doc.layers.some((l) => l.id === layer && l.type === 'player' && !l.locked) === true;
    },
    // 不写图层时是选中的那个（命令面板）；右键菜单会先选中点到的图层
    input: z.strictObject({ layer: LayerId }).optional(),
    output: z.boolean(),
    run: (input) => {
      const layer = input?.layer ?? useAnimationUi.getState().layer;
      return layer ? startPaint(layer, 'skin') : false;
    },
  }),
  defineCommand({
    id: 'animSetSkin',
    titleKey: 'anim.commands.setSkin',
    effect: 'write',
    undoLabelKey: 'anim.history.skin',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layers: LayerIds, skin: SkinValueSchema }),
    output: z.boolean(),
    run: ({ layers, skin }) =>
      apply((doc) => {
        const next = structuredClone(doc);
        for (const l of next.layers) if (l.type === 'player' && layers.includes(l.id)) l.skin = skin;
        return next;
      }),
  }),
  defineCommand({
    id: 'animEditTextures',
    titleKey: 'anim.commands.editTextures',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const cur = currentAnimation();
      const { layer } = useAnimationUi.getState();
      return cur !== null && resolveDoc(cur.doc).layers.some((l) => l.id === layer && !l.locked && texturedContent(l) !== null);
    },
    input: z.strictObject({ layer: LayerId, point: z.tuple([z.number(), z.number()]).optional() }).optional(),
    output: z.boolean(),
    run: (input) => {
      const layer = input?.layer ?? useAnimationUi.getState().layer;
      return layer ? startPaint(layer, 'textures', null, input?.point) : false;
    },
  }),
  defineCommand({
    id: 'animSetTextures',
    titleKey: 'anim.commands.setTextures',
    effect: 'write',
    undoLabelKey: 'anim.history.textures',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 写到的几张换掉，没写到的不动；textures 是 null 时全部换回原来的
    input: z.strictObject({ layers: LayerIds, textures: z.record(z.string().min(1).max(256), z.string().regex(USER_TEXTURE_RE)).nullable() }),
    output: z.boolean(),
    run: ({ layers, textures }) =>
      apply((doc) => {
        const next = structuredClone(doc);
        for (const l of next.layers) {
          if (!layers.includes(l.id) || (l.type !== 'block' && l.type !== 'item' && l.type !== 'player' && l.type !== 'entity' && l.type !== 'structure')) continue;
          if (textures) l.textures = { ...l.textures, ...textures };
          else delete l.textures;
        }
        return next;
      }),
  }),
  defineCommand({
    id: 'animNewModel',
    titleKey: 'anim.commands.newModel',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.newModel',
    enabled: isAnimationActive,
    output: z.boolean(),
    run: () => newModel(),
  }),
  defineCommand({
    id: 'animEditModel',
    titleKey: 'anim.commands.editModel',
    category: 'edit',
    effect: 'read',
    enabled: () => {
      const { layer } = useAnimationUi.getState();
      return currentAnimation()?.doc.layers.some((l) => l.id === layer && l.type === 'model' && l.model !== '' && !l.locked) === true;
    },
    input: z.strictObject({ layer: LayerId }).optional(),
    output: z.boolean(),
    run: (input) => {
      const layer = input?.layer ?? useAnimationUi.getState().layer;
      return layer ? startPaint(layer, 'model') : false;
    },
  }),
  defineCommand({
    id: 'animSetModel',
    titleKey: 'anim.commands.setModel',
    effect: 'write',
    undoLabelKey: 'anim.history.model',
    hideInPalette: true,
    enabled: isAnimationActive,
    // bones：旧名字 → 新名字，跟着改骨骼图层
    input: z.strictObject({ layers: LayerIds, model: ModelIdSchema, bones: z.record(z.string(), z.string()).optional() }),
    output: z.boolean(),
    run: ({ layers, model, bones = {} }) =>
      apply((doc) => {
        const next = structuredClone(doc);
        for (const l of next.layers) if (layers.includes(l.id) && l.type === 'model') l.model = model;
          else if (l.type === 'bone' && l.parent && layers.includes(l.parent) && Object.hasOwn(bones, l.bone)) l.bone = bones[l.bone]!;
          else if (l.attach !== undefined && l.parent && layers.includes(l.parent) && Object.hasOwn(bones, l.attach)) l.attach = bones[l.attach]!;
          else if (l.type === 'fx') {
            if (l.start && l.startPart !== undefined && layers.includes(l.start) && Object.hasOwn(bones, l.startPart)) l.startPart = bones[l.startPart]!;
            if (l.target && l.targetPart !== undefined && layers.includes(l.target) && Object.hasOwn(bones, l.targetPart)) l.targetPart = bones[l.targetPart]!;
          }
        return next;
      }),
  }),
  defineCommand({
    id: 'animRenameLayer',
    titleKey: 'anim.commands.renameLayer',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, name: z.string().trim().min(1).max(60) }),
    output: z.boolean(),
    run: ({ layer, name }) => apply((doc) => renameLayer(doc, layer, name)),
  }),
  defineCommand({
    id: 'animDuplicateLayers',
    titleKey: 'anim.commands.duplicateLayers',
    effect: 'write',
    undoLabelKey: 'anim.history.addLayer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layers: LayerIds }),
    output: z.array(z.string()).nullable(),
    run: ({ layers }) => duplicateSelected(layers),
  }),
  defineCommand({
    id: 'animGroupLayers',
    titleKey: 'anim.commands.groupLayers',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layers: LayerIds }),
    output: z.string().nullable(),
    run: ({ layers }) => groupSelected(layers),
  }),
  defineCommand({
    id: 'animUngroup',
    titleKey: 'anim.commands.ungroup',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId }),
    output: z.boolean(),
    run: ({ layer }) => ungroupLayer(layer),
  }),
  defineCommand({
    id: 'animSetParent',
    titleKey: 'anim.commands.setParent',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, parent: LayerId.nullable() }),
    output: z.boolean(),
    run: ({ layer, parent }) => apply((doc) => setParent(doc, layer, parent)),
  }),
  defineCommand({
    id: 'animAttachLayer',
    titleKey: 'anim.attach.to',
    effect: 'write',
    undoLabelKey: 'anim.history.attach',
    hideInPalette: true,
    enabled: isAnimationActive,
    // to 是角色或模型，null 是取下来；part 是部位或骨骼名。split 只改播放头以后；snap 贴到部位上，不保持原位。
    // sockets、socket 是引擎量的（sockets.ts 的 readSockets）：已经挂着的各个图层的部位、要挂的那个部位现在在哪里
    input: z.strictObject({ layer: LayerId, to: LayerId.nullable(), part: z.string().min(1).max(256).optional(), split: z.boolean().optional(), snap: z.boolean().optional(), sockets: z.record(z.string(), Matrix), socket: Matrix.nullable() }),
    output: z.boolean(),
    run: ({ layer, split, sockets, ...set }) => {
      const cur = currentAnimation();
      if (!cur) return false;
      const r = attachLayer(cur.doc, layer, { ...set, t: editTime(), measured: withSockets(usePreviewStore.getState().contentBounds, sockets), ...(split && { split: { suffix: i18next.t('anim.layers.splitSuffix'), duration: editDuration(cur.doc) } }) }, easeEval);
      if ('error' in r) {
        notify('error', i18next.t(ATTACH_OWN.has(r.error) ? `anim.attach.errors.${r.error}` : `anim.layerEdit.${r.error}`));
        return false;
      }
      if (!replaceDoc(r.doc)) return false;
      if (r.id !== layer) useAnimationUi.getState().selectLayers([r.id]);
      return true;
    },
  }),
  defineCommand({
    id: 'animMoveLayer',
    titleKey: 'anim.commands.moveLayer',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, to: z.int().min(0).max(MAX_LAYERS) }),
    output: z.boolean(),
    run: ({ layer, to }) => apply((doc) => moveLayer(doc, layer, to)),
  }),
  defineCommand({
    id: 'animMoveLayerRelative',
    titleKey: 'anim.commands.moveLayer',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, neighbour: LayerId, place: z.enum(['above', 'below']) }),
    output: z.boolean(),
    run: ({ layer, neighbour, place }) => apply((doc) => moveLayerRelative(doc, layer, neighbour, place)),
  }),
  defineCommand({
    id: 'animSetLayerInterval',
    titleKey: 'anim.commands.setLayerInterval',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: LayerId, from: z.number().min(0).max(MAX_ANIMATION_DURATION).nullable().optional(), to: z.number().min(0).max(MAX_ANIMATION_DURATION).nullable().optional() }),
    output: z.boolean(),
    run: ({ layer, from, to }) => apply((doc) => setLayerInterval(doc, layer, from, to, editDuration(doc))),
  }),
  defineCommand({
    id: 'animSetRepeat',
    titleKey: 'anim.commands.setRepeat',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    // randomWith：和哪个图层共用随机（null 是不再共用），规则见 shared/animation/repeat.ts。复制器的字段由文档 schema 校验（replaceDoc 里）
    input: z.strictObject({ layer: LayerId, repeat: z.unknown(), randomWith: LayerId.nullable().optional() }),
    output: z.boolean(),
    run: ({ layer, repeat, randomWith }) => apply((doc) => setLayerRepeat(doc, layer, repeat, randomWith)),
  }),
  defineCommand({
    id: 'animSetPath',
    titleKey: 'anim.commands.setPath',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    hideInPalette: true,
    enabled: isAnimationActive,
    // path 是 null 时去掉路径；progress 给了就同时把 progress 属性换成它（打开路径时让它从 0 走到 1）
    input: z.strictObject({ layer: LayerId, path: z.unknown(), progress: z.unknown().optional() }),
    output: z.boolean(),
    run: ({ layer, path, progress }) =>
      apply((doc) => {
        const i = doc.layers.findIndex((l) => l.id === layer);
        if (i < 0) return null;
        const next = structuredClone(doc);
        const l = next.layers[i]! as Record<string, unknown> & { props: Record<string, unknown> };
        if (path === null || path === undefined) {
          delete l.path;
          delete l.props.progress;
        } else {
          l.path = JSON.parse(JSON.stringify(path)) as unknown;
          if (progress !== undefined) l.props.progress = JSON.parse(JSON.stringify(progress)) as unknown;
        }
        return next;
      }),
  }),
  defineCommand({
    id: 'animSetFacing',
    titleKey: 'anim.commands.setFacing',
    effect: 'write',
    undoLabelKey: 'anim.history.facing',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 移动时朝前进方向转身；null 关掉。打开时把手打的固定朝向和路径的自动朝向去掉，不然两份转角加在一起
    input: z.strictObject({ layer: LayerId, face: z.strictObject({ smooth: z.number().optional(), lead: z.number().optional() }).nullable() }),
    output: z.boolean(),
    run: ({ layer, face }) =>
      apply((doc) => {
        const next = structuredClone(doc);
        const l = next.layers.find((x) => x.id === layer);
        if (!l || l.locked || !canFace(l)) return null;
        if (face === null) {
          delete l.face;
          delete l.props.facing;
          return next;
        }
        if (!l.face) {
          if (!isKeyed(l.props.rotY)) delete l.props.rotY;
          if (l.path) l.path.orient = false;
        }
        l.face = { smooth: 0.35, lead: 0, ...l.face, ...face };
        return next;
      }),
  }),
  // ---- 作用于选中的图层、带快捷键 ----
  defineCommand({
    id: 'animDuplicateSelection',
    titleKey: 'audioEdit.duplicateSelection',
    shortcut: 'Ctrl+D',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.addLayer',
    enabled: () => hasLayers() || hasSelectedSound(),
    run: async () => {
      if (hasSelectedSound()) await editSelectedSound('duplicate');
      else duplicateSelected();
    },
  }),
  defineCommand({
    id: 'animPrecompose',
    titleKey: 'anim.commands.precompose',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.commands.precompose',
    enabled: hasLayers,
    output: z.string().nullable(),
    run: () => groupSelected(selectedLayers(), true),
  }),
  defineCommand({
    id: 'animGroupSelection',
    titleKey: 'anim.commands.groupSelection',
    shortcut: 'Ctrl+G',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    enabled: hasLayers,
    run: () => void groupSelected(),
  }),
  defineCommand({
    id: 'animUngroupSelection',
    titleKey: 'anim.commands.ungroupSelection',
    shortcut: 'Ctrl+Shift+G',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    enabled: () => {
      const cur = currentAnimation();
      const id = useAnimationUi.getState().layer;
      return !!cur && !!id && cur.doc.layers.find((l) => l.id === id)?.type === 'group';
    },
    run: () => {
      const id = useAnimationUi.getState().layer;
      if (id) ungroupLayer(id);
    },
  }),
];
