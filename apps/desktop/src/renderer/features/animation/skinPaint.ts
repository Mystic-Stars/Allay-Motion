// 就地画玩家的皮肤（docs/model-editor.md 1）：一次编辑的状态。画的过程不碰动画文档，像素直接交给预览引擎；
// 完成时存进皮肤库，动画里只换皮肤的引用，是一步撤销。编辑中有自己的撤销，一笔一步。
import type { SkinValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { create } from 'zustand';
import { resolveDoc } from '../../../shared/animation/resolve';
import { blankSkin, fill, isOuter, readPixel, SKIN_BYTES, SKIN_SIZE, stamp, toHex, fromHex, withoutOuter, type Pixel, type SkinTool } from '../../../shared/animation/skin-paint';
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

export interface SkinSession {
  layer: string;
  /** 哪个工程里的：换了工程就作废 */
  project: string;
  skin: SkinValue;
  /** 用同一张皮肤的全部玩家图层（含自己） */
  sharers: string[];
  base: Uint8Array;
  pixels: Uint8Array;
  undo: Uint8Array[];
  redo: Uint8Array[];
  tool: SkinTool;
  color: string;
  size: number;
  /** 画外层还是本体 */
  outer: boolean;
  showOuter: boolean;
  yaw: number;
  all: boolean;
  saving: boolean;
}

export const useSkinPaint = create<{ session: SkinSession | null }>(() => ({ session: null }));
const get = () => useSkinPaint.getState().session;

/** 改编辑状态；像素、转角、外层显示、范围变了就更新预览 */
export function patchSkinPaint(patch: Partial<SkinSession>): void {
  const s = get();
  if (!s) return;
  useSkinPaint.setState({ session: { ...s, ...patch } });
  if ('pixels' in patch || 'yaw' in patch || 'showOuter' in patch || 'all' in patch) show();
}

function show(): void {
  const s = get();
  if (!s) return;
  const pixels = s.showOuter ? s.pixels.slice() : withoutOuter(s.pixels);
  previewEngine.setPaint({ layers: s.all ? [s.layer, ...s.sharers.filter((id) => id !== s.layer)] : [s.layer], yaw: s.yaw, width: SKIN_SIZE, height: SKIN_SIZE, pixels });
}

const sameSkin = (a: SkinValue, b: SkinValue) => a.source === b.source && a.model === b.model && (a.source !== 'user' || (b.source === 'user' && a.id === b.id));

/** 开始画这个玩家的皮肤；不是玩家、锁着、预览还没好时返回 false */
export async function startSkinPaint(layer: string): Promise<boolean> {
  const cur = currentAnimation();
  if (!cur || get()?.saving) return false;
  const layers = resolveDoc(cur.doc).layers;
  const target = layers.find((l) => l.id === layer);
  if (target?.type !== 'player' || target.locked) return false;
  useTransportStore.getState().setPlaying(false);
  const project = cur.source.ref.id;
  const source = await previewEngine.paintSource(layer).catch(() => null);
  if (useProjectStore.getState().template?.ref.id !== project) return false;
  if (!source) {
    notify('error', i18next.t('anim.skinPaint.notReady'));
    return false;
  }
  // 缺原版素材时贴图是黑紫格，不是皮肤：从灰色的空白皮肤开始
  const base = source.width === SKIN_SIZE && source.height === SKIN_SIZE && source.pixels.length === SKIN_BYTES ? source.pixels : blankSkin();
  const sharers = layers.flatMap((l) => (l.type === 'player' && !l.locked && sameSkin(l.skin, target.skin) ? [l.id] : []));
  const ui = useAnimationUi.getState();
  if (ui.layer !== layer) ui.selectLayers([layer]);
  useSkinPaint.setState({
    session: { layer, project, skin: target.skin, sharers, base, pixels: base.slice(), undo: [], redo: [], tool: 'brush', color: '#3CB7F4', size: 1, outer: false, showOuter: true, yaw: 0, all: false, saving: false },
  });
  show();
  return true;
}

/** 一笔开始：记下现在的像素 */
export function beginStroke(): void {
  const s = get();
  if (s) patchQuiet({ undo: [...s.undo, s.pixels].slice(-MAX_STEPS), redo: [] });
}
function patchQuiet(patch: Partial<SkinSession>): void {
  const s = get();
  if (s) useSkinPaint.setState({ session: { ...s, ...patch } });
}
/** 一笔什么都没改：不留空的一步 */
export function endStroke(): void {
  const s = get();
  const last = s?.undo.at(-1);
  if (s && last && last.every((v, i) => v === s.pixels[i])) patchQuiet({ undo: s.undo.slice(0, -1) });
}

/** 用当前的工具画这几个像素 */
export function paintPixels(points: readonly Pixel[]): void {
  const s = get();
  if (!s || s.saving || points.length === 0) return;
  if (s.tool === 'pick') {
    const color = readPixel(s.pixels, ...points[0]!);
    if (color[3] > 0) patchSkinPaint({ color: toHex(color), tool: 'brush' });
    return;
  }
  const pixels = s.pixels.slice();
  const color = fromHex(s.color);
  for (const p of points) {
    if (s.tool === 'fill') fill(pixels, p, color);
    else stamp(pixels, s.base, p, s.size, s.tool, color);
  }
  // 画到了藏起来的外层：显示出来，不然看不到自己画的
  patchSkinPaint({ pixels, ...(!s.showOuter && points.some(([x, y]) => isOuter(x, y)) ? { showOuter: true } : {}) });
}

export function undoStroke(): void {
  const s = get();
  const last = s?.undo.at(-1);
  if (s && last && !s.saving) patchSkinPaint({ pixels: last, undo: s.undo.slice(0, -1), redo: [...s.redo, s.pixels] });
}
export function redoStroke(): void {
  const s = get();
  const next = s?.redo.at(-1);
  if (s && next && !s.saving) patchSkinPaint({ pixels: next, redo: s.redo.slice(0, -1), undo: [...s.undo, s.pixels] });
}

export function cancelSkinPaint(): void {
  if (!get()) return;
  useSkinPaint.setState({ session: null });
  previewEngine.setPaint(null);
}

/** 存成一张新皮肤，换到图层上（一步撤销）。没存成时留在编辑里，不丢画好的东西 */
export async function finishSkinPaint(): Promise<boolean> {
  const s = get();
  if (!s || s.saving) return false;
  if (s.pixels.every((v, i) => v === s.base[i])) {
    cancelSkinPaint();
    return true;
  }
  patchQuiet({ saving: true });
  const from = s.skin.source === 'user' ? useSkinLibrary.getState().list.find((x) => x.id === (s.skin as { id: string }).id)?.name : undefined;
  const base = from ?? i18next.t(s.skin.model === 'slim' ? 'editor.skin.defaultSlim' : 'editor.skin.defaultWide');
  const suffix = i18next.t('anim.skinPaint.nameSuffix');
  const name = base.endsWith(suffix) ? base : `${base.slice(0, 180)}${suffix}`;
  const saved = await saveSkin(name, await encodePng(s.pixels, SKIN_SIZE, SKIN_SIZE)).catch(() => ({ error: 'write-failed' as const }));
  if (get()?.layer !== s.layer || get()?.project !== s.project) return false;
  if ('error' in saved) {
    patchQuiet({ saving: false });
    notify('error', i18next.t(`editor.skin.importError.${saved.error}`));
    return false;
  }
  const skin: SkinValue = { source: 'user', id: saved.id, model: s.skin.model };
  const ok = await dispatch('animSetSkin', { layers: s.all ? s.sharers : [s.layer], skin }).catch(() => false);
  if (ok !== true) {
    patchQuiet({ saving: false });
    return false;
  }
  cancelSkinPaint();
  return true;
}

// 换了工程、图层被删掉时编辑作废
useProjectStore.subscribe((s, prev) => {
  if (s.template === prev.template) return;
  const session = get();
  if (session && (s.template?.ref.id !== session.project || !s.template.animation?.doc.layers.some((l) => l.id === session.layer))) cancelSkinPaint();
});
