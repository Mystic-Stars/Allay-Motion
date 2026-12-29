// 就地画玩家的皮肤、物品和方块的纹理，改模型的形状（docs/model-editor.md 1）：一次编辑的状态。画的过程不碰动画文档，像素直接交给预览引擎；
// 完成时存成新的皮肤、纹理或模型，动画里只换引用，是一步撤销。编辑中有自己的撤销，一笔一步。
import { parseBbmodel, type ModelData } from '@allay/assets';
import type { PaintAt, SkinValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { create } from 'zustand';
import { addBone, addBox, attachBox, boxModelData, boxPaintSheet, editBone, editBox, MODEL_TEXTURE_PREFIX, outlined, pngUrl, readBoxes, removeBone, removeBox, starterSheet, writeBoxes, type Box, type BoxBone, type BoxSheet, type Face } from '../../../shared/animation/box-model';
import { resolveDoc, type ResolvedLayer } from '../../../shared/animation/resolve';
import { blankSkin, fill, isOuter, readPixel, SKIN_BYTES, SKIN_SHEET, SKIN_SIZE, stamp, textureSheet, toHex, fromHex, withoutOuter, type Pixel, type Sheet, type SkinTool } from '../../../shared/animation/skin-paint';
import { dispatch } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { dropStep, squashStep, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import type { TemplateSource } from '../../templates/catalog';
import { encodePng } from '../cover/png';
import type { PaintDraft } from '../../../shared/editor-drafts';
import { changedImages, paintedModelText, withPaintDraft, type PaintOrigin } from '../drafts/paintDraft';
import { saveModel, useModelLibrary } from '../models/modelLibrary';
import { previewEngine } from '../preview/previewEngine';
import { askConfirm } from '../project/confirm';
import { saveSkin, useSkinLibrary } from '../skins/skinLibrary';
import { currentAnimation } from './source';
import { revealForDetail } from './stageTools';
import { useAnimationUi } from './uiState';

const MAX_STEPS = 200;
/** 选中的长方体描边的颜色 */
const OUTLINE = [255, 200, 60, 255] as const;

/** 改形状的两个工具（选、贴着加一个），只有拼方块的模型有 */
export type PaintTool = SkinTool | 'select' | 'add';

export interface EditedImage {
  /** 皮肤是 skin，其余是贴图的资源 ID */
  id: string;
  /** 给人看的名字；不写时用 id */
  label?: string;
  width: number;
  height: number;
  /** 开始编辑时的像素 */
  base: Uint8Array;
  pixels: Uint8Array;
  sheet: Sheet;
}

/** 能改的形状：长方体、骨骼，和原样带着的动作 */
type Shape = Pick<BoxSheet, 'boxes' | 'bones' | 'animations'>;

interface Step {
  images: EditedImage[];
  shape: Shape | null;
}

export interface ModelEdit {
  id: string;
  /** 开始编辑时的 .bbmodel */
  text: string;
  /** null 是只能画像素（有网格、好几张贴图这些） */
  shape: Shape | null;
  /** 开始时的形状，看有没有改过 */
  base: Shape | null;
  selected: number;
  /** 正在改哪块骨骼，−1 是没有 */
  bone: number;
  /** 新建的：加上这个图层之后的工程。取消时退掉，完成时和加图层并成一步 */
  created: TemplateSource | null;
}

export interface PaintState {
  layer: string;
  origin: PaintOrigin;
  /** 哪个工程里的：换了工程就作废 */
  project: string;
  /** 画的是玩家的皮肤；null 是纹理 */
  skin: SkinValue | null;
  /** 改的是模型图层；null 是皮肤或纹理 */
  model: ModelEdit | null;
  /** 用同一张皮肤、同一种东西的全部图层（含自己） */
  sharers: string[];
  images: EditedImage[];
  /** 右栏展开的是第几张；在画面上画到哪张就换到哪张 */
  active: number;
  /** 每一步是全部的图和形状（没动过的是同一份） */
  undo: Step[];
  redo: Step[];
  tool: PaintTool;
  color: string;
  size: number;
  /** 画外层还是本体（只有皮肤） */
  outer: boolean;
  showOuter: boolean;
  yaw: number;
  pitch: number;
  all: boolean;
  saving: boolean;
}

export const usePaintSession = create<{ session: PaintState | null }>(() => ({ session: null }));
const get = () => usePaintSession.getState().session;

/** 改编辑状态；像素、转角、外层显示、范围变了就更新预览 */
export function patchPaint(patch: Partial<PaintState>): void {
  const s = get();
  if (!s) return;
  usePaintSession.setState({ session: { ...s, ...patch } });
  if ('images' in patch || 'model' in patch || 'tool' in patch || 'yaw' in patch || 'pitch' in patch || 'showOuter' in patch || 'all' in patch) show();
}
function patchQuiet(patch: Partial<PaintState>): void {
  const s = get();
  if (s) usePaintSession.setState({ session: { ...s, ...patch } });
}

const snapshot = (s: PaintState): Step => ({ images: s.images, shape: s.model?.shape ?? null });
const restored = (s: PaintState, { images, shape }: Step): Partial<PaintState> => ({
  images,
  ...(s.model ? { model: { ...s.model, shape, selected: Math.min(s.model.selected, Math.max(0, (shape?.boxes.length ?? 1) - 1)), bone: Math.min(s.model.bone, (shape?.bones.length ?? 0) - 1) } } : {}),
});
const samePixels = (a: Uint8Array, b: Uint8Array) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
const sameStep = (a: Step, b: Step) => a.shape === b.shape && a.images.every((i, k) => samePixels(i.pixels, b.images[k]!.pixels));

/** 能改形状的模型：长方体和它们的贴图 */
export function sheetOf(s: PaintState): BoxSheet | null {
  const image = s.images[0];
  return s.model?.shape && image ? { ...s.model.shape, width: image.width, height: image.height, pixels: image.pixels } : null;
}

/** 形状没变就不重算 */
let drawn: { boxes: Box[]; bones: BoxBone[]; data: ModelData } | null = null;
function dataOf(sheet: BoxSheet): ModelData {
  if (drawn?.boxes !== sheet.boxes || drawn.bones !== sheet.bones) drawn = { boxes: sheet.boxes, bones: sheet.bones, data: boxModelData(sheet) };
  return drawn.data;
}

function show(): void {
  const s = get();
  if (!s) return;
  const sheet = sheetOf(s);
  const marked = sheet && (s.tool === 'select' || s.tool === 'add') ? outlined(sheet, s.model!.selected, OUTLINE) : null;
  const images = s.images.map(({ id, width, height, pixels }) => ({ id, width, height, pixels: marked ?? (s.skin && !s.showOuter ? withoutOuter(pixels) : new Uint8Array(pixels)) }));
  previewEngine.setPaint({ layers: s.all ? [s.layer, ...s.sharers.filter((id) => id !== s.layer)] : [s.layer], yaw: s.yaw, pitch: s.pitch, images, ...(sheet ? { model: dataOf(sheet) } : {}) });
}

const sameSkin = (a: SkinValue, b: SkinValue) => a.source === b.source && a.model === b.model
  && (a.source !== 'user' || (b.source === 'user' && a.id === b.id))
  && (a.source !== 'preset' || (b.source === 'preset' && a.texture === b.texture));
const heldIds = (l: ResolvedLayer) => (l.type === 'player' || l.type === 'entity' ? [l.items?.mainHand, l.items?.offHand].flatMap((i) => (i ? [typeof i === 'string' ? i : i.id] : [])) : []);
/** 图层上能改纹理的是什么：方块、物品、建筑、生物，或玩家的盔甲和手里的东西；没有时为 null */
export function texturedContent(l: ResolvedLayer): string | null {
  if (l.type === 'block') return `block ${l.repeat?.blocks?.map((b) => b.id).join(' ') ?? l.block}`;
  if (l.type === 'item') return `item ${l.item}`;
  if (l.type === 'structure') return l.structure ? `structure ${l.structure}` : null;
  // 同一种生物算同样的，不管手里拿着什么：没用到的贴图写进去也不影响画面
  if (l.type === 'entity') return `entity ${l.entity} ${l.variant ?? ''} ${l.baby}`;
  const worn = l.type === 'player' ? Object.values(l.armor ?? {}).flatMap((p) => (p ? [typeof p === 'string' ? p : 'item' in p ? JSON.stringify(p.item) : p.material] : [])) : [];
  const held = [...heldIds(l), ...worn];
  return held.length > 0 ? `held ${held.join(' ')}` : null;
}
const textureKey = (l: ResolvedLayer) => JSON.stringify(Object.entries(('textures' in l && l.textures) || {}).sort(([x], [y]) => (x < y ? -1 : 1)));
const sameTextures = (a: ResolvedLayer, b: ResolvedLayer) => texturedContent(a) !== null && texturedContent(a) === texturedContent(b) && textureKey(a) === textureKey(b);

/** 刚撤销、加图层或切视图时，先等对应的场景完成渲染。已就绪但没有纹理时仍按原规则返回。 */
async function sourceOf(layer: string, revision: number, wait: boolean, at?: PaintAt): Promise<Awaited<ReturnType<typeof previewEngine.paintSource>>> {
  for (let left = 100; left > 0; left--) {
    if (useProjectStore.getState().revision !== revision) return [];
    if (previewEngine.paintReady) {
      const found = await previewEngine.paintSource(layer, at).catch(() => []);
      if (previewEngine.paintReady && (found.length > 0 || !wait)) return found;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  return [];
}

/**
 * 开始画：skin 是玩家的皮肤，textures 是方块、物品或手里东西的纹理，model 是模型图层的形状和贴图。
 * point 是画面上右键的位置（左上角 0、右下角 1）：建筑只画那里的那种方块，不写时是用到的全部（最多 64 张）。
 * 图层不对、锁着、预览还没好时返回 false。created 是刚为它加了图层的工程（新建模型）
 */
export async function startPaint(layer: string, kind: 'skin' | 'textures' | 'model', created: TemplateSource | null = null, point?: [number, number], draft?: PaintDraft): Promise<boolean> {
  const open = get();
  if (draft && (open || draft.project !== currentAnimation()?.source.ref.id)) return false;
  if (open?.saving) return false;
  if (open?.layer === layer && kind === (open.skin ? 'skin' : open.model ? 'model' : 'textures')) return true;
  if (open && !(await leavePaint())) return false;
  const cur = currentAnimation();
  if (!cur) return false;
  const layers = resolveDoc(cur.doc).layers;
  const target = layers.find((l) => l.id === layer);
  if (!target || target.locked) return false;
  const skin = kind === 'skin' && target.type === 'player' ? target.skin : null;
  const modelId = kind === 'model' && target.type === 'model' && target.model !== '' ? target.model : null;
  if (!skin && modelId === null && (kind !== 'textures' || texturedContent(target) === null)) return false;
  useTransportStore.getState().setPlaying(false);
  const project = cur.source.ref.id;
  const revision = useProjectStore.getState().revision;
  const time = draft?.time ?? useTransportStore.getState().time;
  const at = draft?.at ?? (point && { t: time, point });
  revealForDetail();
  const [all, file] = await Promise.all([sourceOf(layer, revision, created !== null || !!draft, at), modelId === null ? null : (window.allay.models?.read(modelId).catch(() => null) ?? null)]);
  if (useProjectStore.getState().revision !== revision || useProjectStore.getState().template !== cur.source) return false;
  const source = all.filter((i) => (i.id === 'skin') === (skin !== null));
  if (source.length === 0 || (modelId !== null && !file)) {
    notify('error', i18next.t(skin ? 'anim.skinPaint.notReady' : modelId !== null ? 'anim.modelEdit.notReady' : 'anim.texturePaint.notReady'));
    return false;
  }
  const text = file ? new TextDecoder().decode(file) : '';
  const sheet = modelId !== null && source.length === 1 ? readBoxes(text, source[0]!) : null;
  const shape = sheet && shapeOf(sheet);
  const names = modelId !== null ? parseBbmodel(text).data.textures.map((x) => x.name) : [];
  const images = sheet ? [imageOf(sheet)] : source.map(({ id, width, height, pixels }): EditedImage => {
    const label = names[Number(id.slice(MODEL_TEXTURE_PREFIX.length))];
    if (!skin) return { id, ...(label ? { label } : {}), width, height, base: pixels, pixels, sheet: textureSheet(width, height, pixels) };
    // 缺原版素材时贴图是黑紫格，不是皮肤：从灰色的空白皮肤开始
    const base = width === SKIN_SIZE && height === SKIN_SIZE && pixels.length === SKIN_BYTES ? pixels : blankSkin();
    return { id, width: SKIN_SIZE, height: SKIN_SIZE, base, pixels: base, sheet: SKIN_SHEET };
  });
  const sharers = layers.flatMap((l) => (!l.locked && (skin ? l.type === 'player' && sameSkin(l.skin, skin) : modelId !== null ? l.type === 'model' && l.model === modelId : sameTextures(l, target)) ? [l.id] : []));
  const origin: PaintOrigin = {
    key: JSON.stringify(skin ?? modelId ?? [texturedContent(target), textureKey(target)]),
    name: [useProjectStore.getState().name ?? cur.doc.name, target.name].join(' · ').slice(0, 300),
    time, ...(at ? { at } : {}),
  };
  const base: PaintState = {
    layer, project, origin, skin, sharers, images, active: 0, undo: [], redo: [], tool: sheet ? 'select' : 'brush',
    model: modelId === null ? null : { id: modelId, text, shape, base: shape, selected: 0, bone: shape?.boxes[0]!.bone ?? -1, created },
    color: '#3CB7F4', size: 1, outer: false, showOuter: true, yaw: 0, pitch: 0, all: false, saving: false,
  };
  const session = draft ? await withPaintDraft(base, draft) : base;
  if (!session || get() || (draft && currentAnimation()?.source !== cur.source)) return false;
  if (draft) useTransportStore.getState().setTime(time);
  const ui = useAnimationUi.getState();
  if (ui.layer !== layer) ui.selectLayers([layer]);
  usePaintSession.setState({ session });
  show();
  return true;
}

const shapeOf = ({ boxes, bones, animations }: Shape): Shape => ({ boxes, bones, animations });
const imageOf = (sheet: BoxSheet, base = sheet.pixels): EditedImage => ({ id: `${MODEL_TEXTURE_PREFIX}0`, width: sheet.width, height: sheet.height, base, pixels: sheet.pixels, sheet: boxPaintSheet(sheet) });

/** 换成改过形状的一份；选中的方块、骨骼不写时不变 */
function reshape(next: BoxSheet, picked: { selected?: number; bone?: number } = {}): void {
  const s = get();
  if (!s?.model || s.saving) return;
  const image = s.images[0]!;
  const same = next.width === image.width && next.height === image.height && next.pixels === image.pixels;
  patchPaint({ model: { ...s.model, shape: shapeOf(next), ...picked }, ...(same ? {} : { images: [imageOf(next, image.base)] }) });
}

/** 改选中的长方体；一次拖动开始时由数字框调用 beginStroke */
export function editSelected(patch: Partial<Pick<Box, 'from' | 'size' | 'rotation'>>): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (sheet) reshape(editBox(sheet, s.model!.selected, patch));
}
/** 照着第 index 个再加一个，选中它 */
export function addToModel(index: number, face?: Face): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (!sheet || s.saving) return;
  const next = addBox(sheet, index, face);
  if (!next) {
    notify('error', i18next.t('anim.modelEdit.full'));
    return;
  }
  beginStroke();
  reshape(next, { selected: next.boxes.length - 1 });
}
export function removeSelected(): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (!sheet || s.saving || sheet.boxes.length < 2) return;
  beginStroke();
  const at = s.model!.selected;
  reshape(removeBox(sheet, at), { selected: Math.min(at, sheet.boxes.length - 2) });
}
export function selectBox(selected: number): void {
  const s = get();
  if (!s?.model) return;
  // 骨骼那一组跟着换到这个方块的骨骼；没有骨骼的方块不动它，好接着分给它
  const bone = s.model.shape?.boxes[selected]?.bone ?? -1;
  patchPaint({ model: { ...s.model, selected, ...(bone >= 0 ? { bone } : {}) } });
}
export function selectModelBone(bone: number): void {
  const s = get();
  if (s?.model) patchQuiet({ model: { ...s.model, bone } });
}
/** 给选中的方块加一块骨骼 */
export function addModelBone(): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (!sheet || s.saving) return;
  const next = addBone(sheet, s.model!.selected, i18next.t('anim.modelEdit.boneName'));
  if (!next) return;
  beginStroke();
  reshape(next, { bone: next.bones.length - 1 });
}
/** 改正在改的骨骼；拖数字框时一次拖动开始由它调用 beginStroke */
export function editModelBone(patch: Partial<Pick<BoxBone, 'name' | 'origin' | 'parent'>>): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (!sheet) return;
  if (!('origin' in patch)) beginStroke();
  reshape(editBone(sheet, s.model!.bone, patch));
}
export function removeModelBone(): void {
  const s = get();
  const sheet = s && sheetOf(s);
  const at = s?.model?.bone ?? -1;
  if (!sheet || s.saving || at < 0) return;
  beginStroke();
  reshape(removeBone(sheet, at), { bone: Math.min(at, sheet.bones.length - 2) });
}
/** 选中的方块跟着哪块骨骼 */
export function attachSelected(bone: number): void {
  const s = get();
  const sheet = s && sheetOf(s);
  if (!sheet || s.saving) return;
  beginStroke();
  reshape(attachBox(sheet, s.model!.selected, bone), bone >= 0 ? { bone } : {});
}

/** 一笔开始：记下现在的像素和形状 */
export function beginStroke(): void {
  const s = get();
  if (!s) return;
  // 上一次开始了却什么都没改（点进数字框又离开）：不留空的一步
  const last = s.undo.at(-1);
  const undo = last && sameStep(last, snapshot(s)) ? s.undo.slice(0, -1) : s.undo;
  patchQuiet({ undo: [...undo, snapshot(s)].slice(-MAX_STEPS), redo: [] });
}
/** 一笔什么都没改：不留空的一步 */
export function endStroke(): void {
  const s = get();
  const last = s?.undo.at(-1);
  if (s && last && sameStep(last, snapshot(s))) patchQuiet({ undo: s.undo.slice(0, -1) });
}

/** 用当前的工具在第 index 张图上画这几个像素 */
export function paintPixels(index: number, points: readonly Pixel[]): void {
  const s = get();
  const image = s?.images[index];
  if (!s || !image || s.saving || points.length === 0 || s.tool === 'select' || s.tool === 'add') return;
  if (s.tool === 'pick') {
    const color = readPixel(image.pixels, ...points[0]!, image.width);
    if (color[3] > 0) patchPaint({ color: toHex(color), tool: 'brush' });
    return;
  }
  const pixels = image.pixels.slice();
  const color = fromHex(s.color);
  for (const p of points) {
    if (s.tool === 'fill') fill(pixels, p, color, image.sheet);
    else stamp(pixels, image.base, p, s.size, s.tool, color, image.sheet);
  }
  // 画到了藏起来的外层：显示出来，不然看不到自己画的
  const reveal = s.skin && !s.showOuter && points.some(([x, y]) => isOuter(x, y)) ? { showOuter: true } : {};
  patchPaint({ images: s.images.map((i, k) => (k === index ? { ...i, pixels } : i)), active: index, ...reveal });
}

export function undoStroke(): void {
  const s = get();
  const last = s?.undo.at(-1);
  if (s && last && !s.saving) patchPaint({ ...restored(s, last), undo: s.undo.slice(0, -1), redo: [...s.redo, snapshot(s)] });
}
export function redoStroke(): void {
  const s = get();
  const next = s?.redo.at(-1);
  if (s && next && !s.saving) patchPaint({ ...restored(s, next), redo: s.redo.slice(0, -1), undo: [...s.undo, snapshot(s)] });
}

function close(): void {
  usePaintSession.setState({ session: null });
  previewEngine.setPaint(null);
}
function cancelPaint(): void {
  const created = get()?.model?.created;
  if (!get()) return;
  close();
  if (created) dropStep(created);
}

const edited = (s: PaintState) => s.images.some((i) => !samePixels(i.pixels, i.base)) || s.model?.shape !== s.model?.base;
/** 画过、还没完成：关窗口、换工程、改去画别的会丢 */
export function hasUnsavedPaint(): boolean {
  const s = get();
  return s !== null && edited(s);
}
/** 画过东西时问要不要丢；没画过时直接是 true。只问，不退出编辑 */
export async function confirmDropPaint(): Promise<boolean> {
  return !hasUnsavedPaint() || askConfirm({ title: i18next.t('anim.skinPaint.leaveTitle'), body: i18next.t('anim.skinPaint.leaveBody'), confirm: i18next.t('anim.skinPaint.leaveConfirm') });
}
/** 取消编辑；画过东西时先问 */
export async function leavePaint(): Promise<boolean> {
  if (!(await confirmDropPaint())) return false;
  cancelPaint();
  return true;
}

const encode = (i: EditedImage) => encodePng(new Uint8Array(i.pixels), i.width, i.height);

/** 存成一张新皮肤，返回换到图层上的那条命令；没存成时说明原因，返回 null */
async function saveAsSkin(s: PaintState, skin: SkinValue): Promise<Parameters<typeof dispatch> | null> {
  const from = skin.source === 'user' ? useSkinLibrary.getState().list.find((x) => x.id === skin.id)?.name : undefined;
  const base = from ?? i18next.t(skin.model === 'slim' ? 'editor.skin.defaultSlim' : 'editor.skin.defaultWide');
  const suffix = i18next.t('anim.skinPaint.nameSuffix');
  const name = base.endsWith(suffix) ? base : `${base.slice(0, 180)}${suffix}`;
  const saved = await saveSkin(name, await encode(s.images[0]!)).catch(() => ({ error: 'write-failed' as const }));
  if ('error' in saved) {
    notify('error', i18next.t(`editor.skin.importError.${saved.error}`));
    return null;
  }
  return ['animSetSkin', { layers: s.all ? s.sharers : [s.layer], skin: { source: 'user', id: saved.id, model: skin.model } }];
}

/** 只存改过的那几张，别的照旧跟着资源包 */
async function saveAsTextures(s: PaintState): Promise<Parameters<typeof dispatch> | null> {
  const textures: Record<string, string> = {};
  for (const i of s.images) {
    if (samePixels(i.pixels, i.base)) continue;
    const id = await window.allay.textures?.save(await encode(i)).catch(() => null);
    if (!id) {
      notify('error', i18next.t('anim.texturePaint.saveFailed'));
      return null;
    }
    textures[i.id] = `user-texture:${id}`;
  }
  return ['animSetTextures', { layers: s.all ? s.sharers : [s.layer], textures }];
}

/** 存成一个新模型。能改形状的整份重写；别的只换画过的贴图，文件里其余内容原样留着 */
async function saveAsModel(s: PaintState, model: ModelEdit): Promise<Parameters<typeof dispatch> | null> {
  const from = useModelLibrary.getState().list.find((m) => m.id === model.id)?.name ?? i18next.t('anim.layerTypes.model');
  const suffix = i18next.t('anim.skinPaint.nameSuffix');
  const name = model.created || from.endsWith(suffix) ? from : `${from.slice(0, 180)}${suffix}`;
  const text = await paintedModelText(name, model.text, changedImages(s), sheetOf(s));
  const id = await saveModel(name, text);
  // 骨骼改了名：做好的骨骼图层跟着改，不然会失效
  const renamed = Object.fromEntries((model.base?.bones ?? []).flatMap((old) => {
    const now = model.shape?.bones.find((b) => b.uuid === old.uuid)?.name;
    return now === undefined || now === old.name ? [] : [[old.name, now]];
  }));
  return id === null ? null : ['animSetModel', { layers: s.all ? s.sharers : [s.layer], model: id, bones: renamed }];
}

/** 新建模型：起点先存进模型库，加成图层，接着就地编辑 */
export async function newModel(): Promise<boolean> {
  const cur = currentAnimation();
  if (!cur || get()?.saving || !(await leavePaint())) return false;
  const name = i18next.t('anim.modelEdit.newName');
  const sheet = starterSheet(i18next.t('anim.modelEdit.box'));
  const id = await saveModel(name, writeBoxes(sheet, name, pngUrl(await encodePng(new Uint8Array(sheet.pixels), sheet.width, sheet.height))));
  if (!id || currentAnimation()?.source.ref.id !== cur.source.ref.id) return false;
  const layer = await dispatch('animAddModel', { model: id, name }).catch(() => null);
  const created = useProjectStore.getState().template;
  return typeof layer === 'string' && created ? startPaint(layer, 'model', created) : false;
}

/** 存好并换到图层上（一步撤销）。没存成时留在编辑里，不丢画好的东西 */
export async function finishPaint(): Promise<boolean> {
  const s = get();
  if (!s || s.saving) return false;
  // 新建的什么都没改：留下起点那个方块
  if (!edited(s)) {
    close();
    return true;
  }
  patchQuiet({ saving: true });
  const command = await (s.skin ? saveAsSkin(s, s.skin) : s.model ? saveAsModel(s, s.model) : saveAsTextures(s)).catch(() => null);
  if (get()?.layer !== s.layer || get()?.project !== s.project) return false;
  const ok = command !== null && (await dispatch(...command).catch(() => false));
  if (ok !== true) {
    patchQuiet({ saving: false });
    return false;
  }
  if (s.model?.created) squashStep(s.model.created);
  close();
  return true;
}

// 换了工程、图层被删掉时编辑作废
useProjectStore.subscribe((s, prev) => {
  if (s.template === prev.template && s.epoch === prev.epoch) return;
  const session = get();
  if (session && (s.epoch !== prev.epoch || s.template?.ref.id !== session.project || !s.template.animation?.doc.layers.some((l) => l.id === session.layer))) close();
});
