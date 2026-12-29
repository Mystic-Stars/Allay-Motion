import { sameValue, sanitizeParams, type ParamValues } from '@allay/template-sdk';
import i18next from 'i18next';
import { timeShifts } from '../../../shared/animation/resolve';
import {
  collectProjectMedia, MediaFolderTargetSchema, remapProjectMedia,
  type MediaFolderTarget, type ProjectMediaItem, type ProjectMediaReplacement, type ProjectMediaUse,
} from '../../../shared/project-media';
import { importSounds } from '../../audio/sound-library';
import { clearMediaCache } from '../../engine-host/resource-client';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { setAreas, showTab, useAreas } from '../animation/areas';
import { commitDocument } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { previewEngine } from '../preview/previewEngine';
import { activeMediaData } from './media';

type Project = ReturnType<typeof useProjectStore.getState>;

/** 从素材面板回到使用处。版本快照先定位到构图版本区，不能为查看而替换用户当前构图。 */
export function locateMedia(use: ProjectMediaUse): void {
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
      if (!doc.cover) transport.setTime(Math.max(0, (layer.from ?? 0) + (timeShifts(doc).get(layer.id) ?? 0)));
    } else if (use.soundId) {
      const cue = doc.sounds.find((c) => c.id === use.soundId);
      if (cue) {
        transport.setTime(cue.at);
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
      const id = 'file:' + image.ref;
      useProjectStore.getState().setFileName(id, image.name);
      return id;
    }
    case 'skin': {
      const r = await api.skins?.import();
      if (!r || 'canceled' in r) return null;
      if (r.ok) return r.skin.id;
      break;
    }
    case 'model': {
      const r = await api.models?.import();
      if (!r || 'canceled' in r) return null;
      if (r.ok) return r.model.id;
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

export type MediaOperation = { status: 'stale' | 'invalid' | 'canceled' | 'multiple' } | { status: 'ok'; count: number; limited: boolean; replacements?: ProjectMediaReplacement[] };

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

export async function replaceMedia(item: ProjectMediaItem, match = false): Promise<MediaOperation> {
  const before = useProjectStore.getState();
  const nextId = match ? item.matchedId : await pick(item);
  if (nextId === multiple) return { status: 'multiple' };
  if (nextId === item.id && item.currentHash && before === useProjectStore.getState()) return acceptCurrentMedia(item);
  if (!nextId) return { status: 'canceled' };
  const replacements = [{ kind: item.kind, id: item.id, nextId }];
  const status = applyMediaChanges(before, replacements);
  return status === 'ok' ? { status, count: 1, limited: false, replacements } : { status };
}

export async function relinkFolder(items: MediaFolderTarget[]): Promise<MediaOperation> {
  const before = useProjectStore.getState();
  if (!items.length) return { status: 'canceled' };
  const result = await window.allay.project.relinkFolder(items.slice(0, 2048));
  if (result.canceled) return { status: 'canceled' };
  const status = result.replacements.length ? applyMediaChanges(before, result.replacements) : 'ok';
  return status === 'ok' ? { status, count: result.replacements.length, limited: result.limited || items.length > 2048, replacements: result.replacements } : { status };
}
