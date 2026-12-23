// 就地画玩家的皮肤、物品和方块的纹理（docs/model-editor.md 1）：一次编辑的状态。画的过程不碰动画文档，像素直接交给预览引擎；
// 完成时存成新的皮肤或纹理，动画里只换引用，是一步撤销。编辑中有自己的撤销，一笔一步。
import type { SkinValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { create } from 'zustand';
import { resolveDoc, type ResolvedLayer } from '../../../shared/animation/resolve';
import { blankSkin, fill, isOuter, readPixel, SKIN_BYTES, SKIN_SHEET, SKIN_SIZE, stamp, textureSheet, toHex, fromHex, withoutOuter, type Pixel, type Sheet, type SkinTool } from '../../../shared/animation/skin-paint';
import { dispatch } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { encodePng } from '../cover/png';
import { previewEngine } from '../preview/previewEngine';
import { saveSkin, useSkinLibrary } from '../skins/skinLibrary';
import { currentAnimation } from './source';
import { useAnimationUi } from './uiState';

const MAX_STEPS = 200;

export interface EditedImage {
  /** 皮肤是 skin，其余是贴图的资源 ID */
  id: string;
  width: number;
  height: number;
  /** 开始编辑时的像素 */
  base: Uint8Array;
  pixels: Uint8Array;
  sheet: Sheet;
}

export interface PaintState {
  layer: string;
  /** 哪个工程里的：换了工程就作废 */
  project: string;
  /** 画的是玩家的皮肤；null 是纹理 */
  skin: SkinValue | null;
  /** 用同一张皮肤、同一种东西的全部图层（含自己） */
  sharers: string[];
  images: EditedImage[];
  /** 右栏展开的是第几张；在画面上画到哪张就换到哪张 */
  active: number;
  /** 每一步是全部图的像素（没动过的是同一份） */
  undo: Uint8Array[][];
  redo: Uint8Array[][];
  tool: SkinTool;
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
  if ('images' in patch || 'yaw' in patch || 'pitch' in patch || 'showOuter' in patch || 'all' in patch) show();
}
function patchQuiet(patch: Partial<PaintState>): void {
  const s = get();
  if (s) usePaintSession.setState({ session: { ...s, ...patch } });
}

const snapshot = (s: PaintState) => s.images.map((i) => i.pixels);
const withPixels = (s: PaintState, all: readonly Uint8Array[]) => s.images.map((i, k) => ({ ...i, pixels: all[k]! }));
const samePixels = (a: Uint8Array, b: Uint8Array) => a === b || a.every((v, i) => v === b[i]);

function show(): void {
  const s = get();
  if (!s) return;
  const images = s.images.map(({ id, width, height, pixels }) => ({ id, width, height, pixels: s.skin && !s.showOuter ? withoutOuter(pixels) : new Uint8Array(pixels) }));
  previewEngine.setPaint({ layers: s.all ? [s.layer, ...s.sharers.filter((id) => id !== s.layer)] : [s.layer], yaw: s.yaw, pitch: s.pitch, images });
}

const sameSkin = (a: SkinValue, b: SkinValue) => a.source === b.source && a.model === b.model && (a.source !== 'user' || (b.source === 'user' && a.id === b.id));
const heldIds = (l: ResolvedLayer) => (l.type === 'player' || l.type === 'entity' ? [l.items?.mainHand, l.items?.offHand].flatMap((i) => (i ? [typeof i === 'string' ? i : i.id] : [])) : []);
/** 图层上能改纹理的是什么：方块、物品，或角色手里的东西；没有时为 null */
export function texturedContent(l: ResolvedLayer): string | null {
  if (l.type === 'block') return `block ${l.repeat?.blocks?.map((b) => b.id).join(' ') ?? l.block}`;
  if (l.type === 'item') return `item ${l.item}`;
  const held = heldIds(l);
  return held.length > 0 ? `held ${held.join(' ')}` : null;
}
const sameTextures = (a: ResolvedLayer, b: ResolvedLayer) => {
  const of = (l: ResolvedLayer) => JSON.stringify(Object.entries(('textures' in l && l.textures) || {}).sort(([x], [y]) => (x < y ? -1 : 1)));
  return texturedContent(a) !== null && texturedContent(a) === texturedContent(b) && of(a) === of(b);
};

/** 开始画：skin 是玩家的皮肤，textures 是方块、物品或手里东西的纹理。图层不对、锁着、预览还没好时返回 false */
export async function startPaint(layer: string, kind: 'skin' | 'textures'): Promise<boolean> {
  const cur = currentAnimation();
  if (!cur || get()?.saving) return false;
  const layers = resolveDoc(cur.doc).layers;
  const target = layers.find((l) => l.id === layer);
  if (!target || target.locked) return false;
  const skin = kind === 'skin' && target.type === 'player' ? target.skin : null;
  if (!skin && (kind === 'skin' || texturedContent(target) === null)) return false;
  useTransportStore.getState().setPlaying(false);
  const project = cur.source.ref.id;
  const all = await previewEngine.paintSource(layer).catch(() => []);
  if (useProjectStore.getState().template?.ref.id !== project) return false;
  const source = all.filter((i) => (i.id === 'skin') === (skin !== null));
  if (source.length === 0) {
    notify('error', i18next.t(skin ? 'anim.skinPaint.notReady' : 'anim.texturePaint.notReady'));
    return false;
  }
  const images = source.map(({ id, width, height, pixels }): EditedImage => {
    if (!skin) return { id, width, height, base: pixels, pixels, sheet: textureSheet(width, height, pixels) };
    // 缺原版素材时贴图是黑紫格，不是皮肤：从灰色的空白皮肤开始
    const base = width === SKIN_SIZE && height === SKIN_SIZE && pixels.length === SKIN_BYTES ? pixels : blankSkin();
    return { id, width: SKIN_SIZE, height: SKIN_SIZE, base, pixels: base, sheet: SKIN_SHEET };
  });
  const sharers = layers.flatMap((l) => (!l.locked && (skin ? l.type === 'player' && sameSkin(l.skin, skin) : sameTextures(l, target)) ? [l.id] : []));
  const ui = useAnimationUi.getState();
  if (ui.layer !== layer) ui.selectLayers([layer]);
  usePaintSession.setState({
    session: { layer, project, skin, sharers, images, active: 0, undo: [], redo: [], tool: 'brush', color: '#3CB7F4', size: 1, outer: false, showOuter: true, yaw: 0, pitch: 0, all: false, saving: false },
  });
  show();
  return true;
}

/** 一笔开始：记下现在的像素 */
export function beginStroke(): void {
  const s = get();
  if (s) patchQuiet({ undo: [...s.undo, snapshot(s)].slice(-MAX_STEPS), redo: [] });
}
/** 一笔什么都没改：不留空的一步 */
export function endStroke(): void {
  const s = get();
  const last = s?.undo.at(-1);
  if (s && last && s.images.every((i, k) => samePixels(i.pixels, last[k]!))) patchQuiet({ undo: s.undo.slice(0, -1) });
}

/** 用当前的工具在第 index 张图上画这几个像素 */
export function paintPixels(index: number, points: readonly Pixel[]): void {
  const s = get();
  const image = s?.images[index];
  if (!s || !image || s.saving || points.length === 0) return;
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
  if (s && last && !s.saving) patchPaint({ images: withPixels(s, last), undo: s.undo.slice(0, -1), redo: [...s.redo, snapshot(s)] });
}
export function redoStroke(): void {
  const s = get();
  const next = s?.redo.at(-1);
  if (s && next && !s.saving) patchPaint({ images: withPixels(s, next), redo: s.redo.slice(0, -1), undo: [...s.undo, snapshot(s)] });
}

export function cancelPaint(): void {
  if (!get()) return;
  usePaintSession.setState({ session: null });
  previewEngine.setPaint(null);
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

/** 存好并换到图层上（一步撤销）。没存成时留在编辑里，不丢画好的东西 */
export async function finishPaint(): Promise<boolean> {
  const s = get();
  if (!s || s.saving) return false;
  if (s.images.every((i) => samePixels(i.pixels, i.base))) {
    cancelPaint();
    return true;
  }
  patchQuiet({ saving: true });
  const command = await (s.skin ? saveAsSkin(s, s.skin) : saveAsTextures(s)).catch(() => null);
  if (get()?.layer !== s.layer || get()?.project !== s.project) return false;
  const ok = command !== null && (await dispatch(...command).catch(() => false));
  if (ok !== true) {
    patchQuiet({ saving: false });
    return false;
  }
  cancelPaint();
  return true;
}

// 换了工程、图层被删掉时编辑作废
useProjectStore.subscribe((s, prev) => {
  if (s.template === prev.template) return;
  const session = get();
  if (session && (s.template?.ref.id !== session.project || !s.template.animation?.doc.layers.some((l) => l.id === session.layer))) cancelPaint();
});
