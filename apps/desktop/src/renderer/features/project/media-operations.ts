import { sameValue, sanitizeParams, type ParamValues } from '@allay/template-sdk';
import i18next from 'i18next';
import { timeShifts } from '../../../shared/animation/resolve';
import type { ModelReplacementPreview, ModelReplacementRequest } from '../../../shared/models';
import {
  collectProjectMedia, MediaFolderTargetSchema, remapProjectMedia,
  type MediaFolderTarget, type ProjectMediaItem, type ProjectMediaReplacement, type ProjectMediaUse,
} from '../../../shared/project-media';
import { eventFiles, importSounds } from '../../audio/sound-library';
import { soundBank } from '../../audio/app-audio';
import { clearMediaCache } from '../../engine-host/resource-client';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { setAreas, showTab, useAreas } from '../animation/areas';
import { seekShot } from '../animation/shotTools';
import { commitDocument } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { previewEngine } from '../preview/previewEngine';
import { activeMediaData, inspectProjectMedia } from './media';

type Project = ReturnType<typeof useProjectStore.getState>;

/** 从素材面板回到使用处。版本快照先定位到构图版本区，不能为查看而替换用户当前构图。 */
export function locateMedia(use: ProjectMediaUse, at?: number): void {
  const { template } = useProjectStore.getState();
  if (!template) return;
  const ui = useUiStore.getState();
  ui.openDialog(null);
  if (use.coverVersion) {
    setAreas({ left: true });
    useUiStore.setState({ leftTab: 'coverEdit' });
    return;
  }
  const doc = template.animation?.doc;
  if (doc) {
    const transport = useTransportStore.getState();
    transport.setPlaying(false);
    const animation = useAnimationUi.getState();
    animation.setInside(null);
    useAreas.setState({ max: null, query: '' });
    setAreas({ side: true });
    if (use.layerId) {
      const layer = doc.layers.find((l) => l.id === use.layerId);
      if (!layer) return;
      const folded = { ...animation.folded };
      for (let parent = layer.parent; parent; parent = doc.layers.find((l) => l.id === parent)?.parent) delete folded[parent];
      useAnimationUi.setState({ folded });
      animation.select({ layer: layer.id, key: null });
      showTab('content');
      if (!doc.cover) seekShot(at ?? Math.max(0, (layer.from ?? 0) + (timeShifts(doc).get(layer.id) ?? 0)));
    } else if (use.soundId) {
      const cue = doc.sounds.find((c) => c.id === use.soundId);
      if (cue) {
        seekShot(at ?? cue.at);
        animation.selectSound(use.soundId);
        showTab('sound');
      }
    } else if (use.key) showTab('params');
  } else if (use.key) {
    const def = template.params.find((p) => p.key === use.key);
    if (def?.group) ui.setGroupCollapsed(template.ref.id, def.group, false);
    if (ui.settings.layout.right.collapsed) ui.setPanel('right', { ...ui.settings.layout.right, collapsed: false });
    useUiStore.setState({ rightTab: 'props' });
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>('[data-testid="param-row-' + CSS.escape(use.key!) + '"]');
      row?.scrollIntoView({ block: 'center' });
      row?.querySelector<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')?.focus();
    });
  }
}

export function folderTarget(item: ProjectMediaItem): MediaFolderTarget | null {
  if (item.status !== 'missing' && item.status !== 'changed') return null;
  const candidate = MediaFolderTargetSchema.safeParse({ kind: item.kind, id: item.id, hash: item.hash });
  return candidate.success ? candidate.data : null;
}

export function canReplace(item: ProjectMediaItem): boolean {
  if (item.kind === 'shader' || item.kind === 'template') return false;
  if (item.kind !== 'asset') return true;
  const template = useProjectStore.getState().template;
  if (!template) return false;
  const animation = template.animation;
  return item.uses.every((u) => {
    if (!animation) return !!u.key && template.params.some((p) => p.key === u.key && p.type === 'texture' && p.allowFile);
    if (u.coverVersion) return false;
    const layer = animation.doc.layers.find((l) => l.id === u.layerId);
    return !!layer && (layer.type === 'template' || (!u.key && (layer.type === 'image' || layer.type === 'player')));
  });
}

const multiple = Symbol('multiple');

/** 手动选的是另一份素材，只有当前工程的所有使用处跟着改。从不改写原库条目。 */
async function pick(item: ProjectMediaItem): Promise<string | null | typeof multiple> {
  const api = window.allay;
  switch (item.kind) {
    case 'image': case 'asset': case 'texture': {
      const image = await api.files.pickImage();
      if (!image) return null;
      const bytes = await api.files.read(image.ref);
      if (!bytes) break;
      if (item.kind === 'texture') {
        const id = await api.textures?.save(bytes);
        if (id) return 'user-texture:' + id;
        break;
      }
      // 不拿损坏的图片替换仍可用的原件。
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      bitmap.close();
      return 'file:' + image.ref;
    }
    case 'skin': {
      const r = await api.skins?.import();
      if (!r || 'canceled' in r) return null;
      if (r.ok) return r.skin.id;
      break;
    }
    case 'video': {
      const r = await api.videos?.import();
      if (!r || 'canceled' in r) return null;
      if (r.ok) return r.video.id;
      break;
    }
    case 'structure': {
      const r = await api.structures.import();
      if ('canceled' in r) return null;
      if (r.ok) return r.structure.id;
      break;
    }
    case 'font': {
      const r = await api.fonts.import();
      if ('canceled' in r) return null;
      if (r.ok) return r.font.id;
      break;
    }
    case 'sound': {
      const sounds = await importSounds();
      if (sounds.length > 1) return multiple;
      return sounds.at(0) ?? null;
    }
    default: return null;
  }
  throw new Error('media rejected');
}

/** 一次重链只提交一次。对话框开着时工程可能被重开或通过本地连接修改，不能覆盖后来改过的版本。 */
export function applyMediaChanges(before: Project, changes: ProjectMediaReplacement[]): 'ok' | 'stale' | 'invalid' {
  const s = useProjectStore.getState();
  if (before.epoch !== s.epoch || before.revision !== s.revision) return 'stale';
  const data = activeMediaData();
  const template = s.template;
  if (!data || !template || template.animation?.issues.length) return 'invalid';
  const next = remapProjectMedia(data, changes, template.params);
  const success = withOrigin({ source: 'ui', labelKey: 'mediaFlow.relink' }, () => {
    if (next.animation) return commitDocument(next.animation) === null;
    const patch: ParamValues = {};
    for (const ref of collectProjectMedia(data, template.params)) {
      if (!changes.some((r) => r.kind === ref.kind && r.id === ref.id)) continue;
      for (const use of ref.uses) if (use.key && Object.hasOwn(next.params, use.key)) patch[use.key] = next.params[use.key]!;
    }
    const checked = sanitizeParams(template.params, { ...s.params, ...patch }, { locale: i18next.language });
    if (!Object.entries(patch).every(([key, value]) => sameValue(checked[key], value))) return false;
    s.setParams(patch, i18next.language);
    return true;
  });
  if (!success) return 'invalid';
  clearMediaCache();
  previewEngine.retry();
  return 'ok';
}

type PreparedModel = Extract<ModelReplacementPreview, { ok: true }>;
export interface MediaReview {
  before: Project;
  rows: { item: ProjectMediaItem; target?: ProjectMediaReplacement }[];
  limited: boolean;
  unmatched: number;
  model?: { preview: PreparedModel; request: ModelReplacementRequest };
  layerId?: string;
  adopt?: boolean;
  byContent?: boolean;
  images?: Map<string, { name: string; hash: string }>;
}
export type ReviewScope = 'layer' | 'project' | 'library';
export type MediaOperation = { status: 'stale' | 'invalid' | 'canceled' | 'multiple' } | { status: 'ok'; count: number; limited: boolean; replacements?: ProjectMediaReplacement[] } | { status: 'review'; review: MediaReview };

/** 取消、关闭或在选文件期间切换工程时及时销毁票据。取消不动工程，也不动共用模型库。 */
export async function cancelReview(review: MediaReview): Promise<void> {
  const model = review.model;
  if (model) await window.allay.models?.replace({ ...model.request, ticket: model.preview.ticket, scope: 'cancel' }).catch(() => undefined);
}

export function currentReview(review: MediaReview): boolean {
  const s = useProjectStore.getState();
  return s.epoch === review.before.epoch && s.revision === review.before.revision && !!s.template && !s.template.animation?.issues.length;
}

export function reviewCurrentVersion(item: ProjectMediaItem): MediaOperation {
  return { status: 'review', review: { before: useProjectStore.getState(), rows: [{ item }], limited: false, unmatched: 0, adopt: true } };
}

/** 明确采用库里的新版本。只更新工程用于核对的摘要，不改写模型库、音效库或任何图层。 */
export async function acceptCurrentMedia(item: ProjectMediaItem): Promise<MediaOperation> {
  const { kind, id, currentHash } = item;
  const s = useProjectStore.getState();
  if (!s.template || !currentHash || (kind !== 'model' && kind !== 'sound')) return { status: 'invalid' };
  const hints = (s.template.mediaHints ?? []).filter((h) => h.kind !== kind || h.id !== id);
  hints.push({ kind, id, hash: currentHash, name: item.name.replace(/[\\/]/g, '_').slice(0, 200) });
  useProjectStore.setState({ template: { ...s.template, mediaHints: hints }, revision: s.revision + 1, origin: { source: 'ui', labelKey: 'mediaFlow.accept' } });
  clearMediaCache();
  previewEngine.retry();
  return { status: 'ok', count: 1, limited: false };
}

export async function replaceMedia(item: ProjectMediaItem, match = false, layerId?: string): Promise<MediaOperation> {
  const before = useProjectStore.getState();
  if (item.kind === 'model' && !match) {
    const request = { id: item.id, epoch: before.epoch, revision: before.revision };
    const preview = await window.allay.models?.previewReplacement(request);
    if (!preview || 'canceled' in preview) return { status: 'canceled' };
    if (!preview.ok) return { status: 'invalid' };
    const review: MediaReview = { before, rows: [{ item }], limited: false, unmatched: 0, model: { preview, request }, ...(layerId && { layerId }) };
    if (!currentReview(review)) {
      await cancelReview(review);
      return { status: 'stale' };
    }
    return { status: 'review', review };
  }
  const nextId = match ? item.matchedId : await pick(item);
  if (nextId === multiple) return { status: 'multiple' };
  if (!nextId) return { status: 'canceled' };
  const review: MediaReview = { before, rows: [{ item, target: { kind: item.kind, id: item.id, nextId } }], limited: false, unmatched: 0, byContent: match };
  await recordImages(review);
  if (!currentReview(review)) return { status: 'stale' };
  return nextId === item.id && item.currentHash ? reviewCurrentVersion(item) : { status: 'review', review };
}

export async function relinkFolder(items: MediaFolderTarget[], entries: readonly ProjectMediaItem[]): Promise<MediaOperation> {
  const before = useProjectStore.getState();
  if (!items.length) return { status: 'canceled' };
  const result = await window.allay.project.relinkFolder(items.slice(0, 2048));
  if (result.canceled) return { status: 'canceled' };
  const limited = result.limited || items.length > 2048;
  const byId = new Map(entries.map((e) => [e.kind + ':' + e.id, e]));
  const rows = result.replacements.flatMap((target) => {
    const item = byId.get(target.kind + ':' + target.id);
    return item ? [{ item, target }] : [];
  });
  if (!rows.length) return { status: 'ok', count: 0, limited };
  const review: MediaReview = { before, rows, limited, unmatched: items.length - rows.length, byContent: true };
  await recordImages(review);
  return currentReview(review) ? { status: 'review', review } : { status: 'stale' };
}

/** 选中后先记一次摘要。对比窗开着时同一位置的文件仍有可能被改写、移走或换成链接。 */
async function recordImages(review: MediaReview): Promise<void> {
  const ids = review.rows.flatMap(({ target }) => target?.nextId.startsWith('file:') ? [target.nextId] : []);
  if (!ids.length) return;
  const images = await window.allay.project.inspectImages(ids);
  review.images = new Map(images.flatMap((m) => m.status === 'ok' && m.hash ? [[m.id, { name: m.name, hash: m.hash }] as const] : []));
}

/** 批量操作中未逐个展开查看的项目也要检查。任一选中的候选失效就保留整组原引用。 */
async function verifyTargets(review: MediaReview, selection: ReadonlySet<number>): Promise<boolean> {
  const rows = review.rows.filter((_, index) => selection.has(index));
  const api = window.allay;
  const files = rows.flatMap(({ target }) => target?.nextId.startsWith('file:') ? [target.nextId] : []);
  const images = new Map((files.length ? await api.project.inspectImages(files) : []).map((m) => [m.id, m]));
  const models = rows.some(({ item }) => item.kind === 'model') ? await api.models?.list() : undefined;
  const videos = rows.some(({ item }) => item.kind === 'video') ? await api.videos?.list() : undefined;
  for (const { item, target } of rows) {
    if (!target) return false;
    const id = target.nextId;
    if (id.startsWith('file:')) {
      const state = images.get(id);
      if (state?.status !== 'ok' || !state.hash || state.hash !== review.images?.get(id)?.hash) return false;
      if (review.byContent && item.hash && item.hash !== state.hash) return false;
    } else if (item.kind === 'model') {
      const entry = models?.find((m) => m.id === id);
      if (!entry || entry.hash !== item.hash || !await api.models?.read(id)) return false;
    } else if (item.kind === 'skin' && !await api.skins?.read(id)) return false;
    else if (item.kind === 'video' && !videos?.some((v) => v.id === id)) return false;
    else if (item.kind === 'structure' && !await api.structures.info(id)) return false;
    else if (item.kind === 'texture' && !await api.textures?.read(id.slice('user-texture:'.length))) return false;
    else if (item.kind === 'font' && !await api.fonts.read(id)) return false;
    else if (item.kind === 'sound') {
      const file = (await eventFiles(id))[0];
      if (!file || !await soundBank.buffer(file)) return false;
    }
  }
  return rows.length > 0;
}

/** 确认时只使用之前看过的候选。共用模型替换不篡改任何动作或骨骼轨道。 */
export async function confirmReview(review: MediaReview, selection: ReadonlySet<number>, scope: ReviewScope, confirmShared = false): Promise<MediaOperation> {
  const { before, model, layerId } = review;
  if (!currentReview(review)) {
    await cancelReview(review);
    return { status: 'stale' };
  }
  if (!selection.size || (scope === 'layer' && !layerId) || (scope === 'library' && (!confirmShared || !model?.preview.originalHash))) return { status: 'invalid' };
  if (review.adopt) {
    const item = review.rows[0]!.item;
    const live = (await inspectProjectMedia()).find((r) => r.kind === item.kind && r.id === item.id);
    if (!live || live.currentHash !== item.currentHash || !currentReview(review)) return { status: 'stale' };
    return acceptCurrentMedia(item);
  }
  if (!model && (!await verifyTargets(review, selection) || !currentReview(review))) return { status: 'stale' };
  const replacements = review.rows.flatMap((row, index) => selection.has(index) && row.target ? [row.target] : []);
  if (model) {
    const api = window.allay.models;
    if (!api || !selection.has(0)) return { status: 'invalid' };
    const { request, preview } = model;
    const token = { ...request, ticket: preview.ticket };
    const layer = before.template?.animation?.doc.layers.find((l) => l.id === layerId);
    if (scope === 'layer' && (layer?.type !== 'model' || layer.model !== request.id || layer.locked)) return { status: 'invalid' };
    const result = await api.replace(scope === 'library' ? { ...token, scope, confirmShared: true } : { ...token, scope: 'project' });
    if ('canceled' in result) return { status: 'canceled' };
    if (!result.ok) return { status: result.error === 'stale' ? 'stale' : 'invalid' };
    if (scope === 'library') {
      if (result.model.id !== request.id || result.model.hash !== preview.candidateHash) return { status: 'invalid' };
      return { status: 'ok', count: 1, limited: false };
    }
    if (!currentReview(review)) return { status: 'stale' };
    if (scope === 'layer') {
      const doc = before.template!.animation!.doc;
      const layers = doc.layers.map((l) => l.id === layerId && l.type === 'model' ? { ...l, model: result.model.id } : l);
      const failure = withOrigin({ source: 'ui', labelKey: 'mediaFlow.relink' }, () => commitDocument({ ...doc, layers }));
      if (failure) return { status: 'invalid' };
      clearMediaCache();
      previewEngine.retry();
      return { status: 'ok', count: 1, limited: false };
    }
    replacements.push({ kind: 'model', id: request.id, nextId: result.model.id });
  }
  if (!replacements.length) return { status: 'invalid' };
  const status = applyMediaChanges(before, replacements);
  if (status === 'ok' && review.images) {
    const names = { ...useProjectStore.getState().fileNames };
    for (const { nextId } of replacements) {
      const image = review.images.get(nextId);
      if (image) names[nextId] = image.name;
    }
    useProjectStore.setState({ fileNames: names });
  }
  return status === 'ok' ? { status, count: replacements.length, limited: review.limited, replacements } : { status };
}
