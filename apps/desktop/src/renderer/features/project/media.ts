// 统一供工程素材、导出和检查面板使用。只查本机现状，不触发下载，也不把文件路径交给调用者。
import { localize, ParamValuesSchema, type ParamDef, type ParamValues } from '@allay/template-sdk';
import i18next from 'i18next';
import type { ProjectData } from '../../../shared/project';
import { collectProjectMedia, remapProjectMedia, type ProjectMediaItem, type ProjectMediaRef, type ProjectMediaReplacement } from '../../../shared/project-media';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { projectData } from './actions';

export type { ProjectMediaItem, ProjectMediaRef };

/** 另存只记偏离默认值的参数，排查时要把模板默认值、临时换成默认值的离线结构都算进去。 */
export function activeMediaData(): ProjectData | null {
  const s = useProjectStore.getState();
  const data = projectData(s);
  if (!data || data.animation) return data;
  return { ...data, params: { ...s.params, ...s.template?.offlineStructures } };
}

function shortId(id: string): string {
  const match = /^([a-z-]+:)?([a-f0-9]{32,64})$/.exec(id);
  return match ? match[2]!.slice(0, 12) + '…' : id;
}

/** 模型和同名音效可能换了内容。音频只读取本机导入层，绝不调用需要联网的获取方法。 */
async function soundHash(id: string): Promise<string | null> {
  const slug = /^allay_user:imported\.([a-z0-9_]{1,64})$/.exec(id)?.[1];
  if (!slug) return null;
  for (const ext of ['ogg', 'wav']) {
    const bytes = await window.allay.resources.read('assets/allay_user/sounds/imported/' + slug + '.' + ext);
    if (!bytes) continue;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return null;
}

/** 频道变体可能单独引用工程里没有的图片。参数快照只随当前队列留在内存里。 */
export interface MediaVariant {
  fileName?: string;
  params?: ParamValues;
}

/** 和工程里的重链使用同一组字段规则。普通队列项始终跟随工程，不为它们复制一份参数。 */
export function remapMediaVariants<T extends MediaVariant>(variants: T[], changes: readonly ProjectMediaReplacement[], data: ProjectData, defs: readonly ParamDef[]): T[] {
  if (data.animation || !changes.length || !variants.some((v) => v.params)) return variants;
  return variants.map((v) => {
    if (!v.params) return v;
    const next = remapProjectMedia({ ...data, params: v.params, shader: undefined }, changes, defs);
    return { ...v, params: ParamValuesSchema.parse(next.params) };
  });
}

export async function inspectProjectMedia(data: ProjectData | null = activeMediaData(), defs?: readonly ParamDef[], variants?: readonly MediaVariant[]): Promise<ProjectMediaItem[]> {
  if (!data) return [];
  const active = useProjectStore.getState().template;
  const params = defs ?? (active?.ref.id === data.template.id && active.ref.version === data.template.version ? active.params : undefined);
  const entries = collectProjectMedia(data, params);
  const labels = new Map(params?.map((p) => [p.key, localize(p.label, i18next.language)]));
  for (const entry of entries) {
    for (const use of entry.uses) if (use.key && !use.layerId && !use.soundId) use.label = labels.get(use.key) || use.label;
  }
  if (!data.animation && variants?.some((v) => v.params)) {
    const seen = new Map(entries.map((item) => [item.kind + ':' + item.id, item]));
    for (const [i, variant] of variants.entries()) {
      if (!variant.params) continue;
      for (const item of collectProjectMedia({ ...data, params: variant.params, shader: undefined }, params)) {
        const key = item.kind + ':' + item.id;
        const uses = item.uses.map((use) => ({
          ...use, variantIndex: i, label: [`#${i + 1}`, variant.fileName, (use.key && labels.get(use.key)) || use.label].filter(Boolean).join(' · '),
        }));
        const existing = seen.get(key);
        if (existing) existing.uses.push(...uses);
        else {
          const entry = { ...item, uses };
          entries.push(entry);
          seen.set(key, entry);
        }
      }
    }
  }
  const api = window.allay;
  const has = (kind: ProjectMediaItem['kind']) => entries.some((r) => r.kind === kind);
  const [skins, models, videos, structures, fonts, sounds, shaders, templates] = await Promise.all([
    has('skin') ? api.skins?.list() : undefined,
    has('model') ? api.models?.list() : undefined,
    has('video') ? api.videos?.list() : undefined,
    has('structure') ? api.structures.list() : undefined,
    has('font') ? api.fonts.list() : undefined,
    has('sound') ? api.resources.soundLibrary() : undefined,
    has('shader') ? api.resources.shaderPacks() : undefined,
    has('template') ? api.templates.list() : undefined,
  ]);
  const ids = entries.filter((r) => r.kind === 'image').map((r) => r.id);
  const images = new Map<string, Awaited<ReturnType<typeof api.project.inspectImages>>[number]>();
  for (let start = 0; start < ids.length; start += 2048) {
    for (const state of await api.project.inspectImages(ids.slice(start, start + 2048))) images.set(state.id, state);
  }
  const hints = new Map(data.mediaHints?.map((hint) => [hint.kind + ':' + hint.id, hint]));
  const result: ProjectMediaItem[] = [];
  for (const entry of entries) {
    const { id, kind } = entry;
    const hint = hints.get(kind + ':' + id);
    const item: ProjectMediaItem = { ...entry, name: hint?.name ?? shortId(id), status: 'missing', ...(hint && { hash: hint.hash }) };
    item.source = i18next.t(`mediaFlow.sources.${kind}`);
    switch (kind) {
      case 'image': {
        const image = images.get(id);
        if (image) {
          item.status = image.status;
          item.needsPermission = image.needsPermission;
          if (image.hash) item.hash = image.hash;
        }
        item.name = image?.name || item.uses[0]!.label;
        break;
      }
      case 'asset': {
        const source = data.animation ? data.assetSource : data.template;
        item.name = id.slice('asset:'.length);
        if (source) item.source += ' · ' + source.id + ' @ ' + source.version;
        if (source && await api.templates.readAsset(source, item.name)) item.status = 'ok';
        break;
      }
      case 'model': {
        const model = models?.find((m) => m.id === id);
        if (!models) item.status = 'unverified';
        if (model && await api.models?.read(id)) {
          item.name = model.name;
          item.hash = hint?.hash ?? model.hash;
          item.status = model.hash === item.hash ? 'ok' : 'changed';
          if (item.status === 'changed') item.currentHash = model.hash;
        }
        if (item.status !== 'ok' && hint) {
          const found = models?.find((m) => m.id !== id && m.hash === hint.hash);
          if (found && await api.models?.read(found.id)) item.matchedId = found.id;
        }
        break;
      }
      case 'skin': {
        const skin = skins?.find((s) => s.id === id);
        if (!skins) item.status = 'unverified';
        if (skin && await api.skins?.read(id)) {
          item.name = skin.name;
          item.status = 'ok';
        }
        break;
      }
      case 'video': {
        const video = videos?.find((v) => v.id === id);
        if (!videos) item.status = 'unverified';
        if (video) {
          item.name = video.name;
          item.status = 'ok';
        }
        break;
      }
      case 'texture':
        if (!api.textures) item.status = 'unverified';
        else if (await api.textures.read(id.slice('user-texture:'.length))) item.status = 'ok';
        break;
      case 'structure': {
        const structure = structures?.user.find((s) => s.id === id);
        if (!id.startsWith('user:')) item.source = i18next.t('mediaFlow.sources.vanilla') + (structures?.vanilla.gameVersion ? ' · ' + structures.vanilla.gameVersion : '');
        if (structure && await api.structures.info(id)) {
          item.name = structure.name;
          item.status = 'ok';
          if (entry.uses.some((u) => u.key && active?.offlineStructures?.[u.key] === id)) {
            // 打开时暂用默认结构，后来已重新导入，仍需把显示的临时值换回。
            item.status = 'changed';
            item.matchedId = id;
          }
        } else if (structures?.vanilla.ids.includes(id)) item.status = 'ok';
        break;
      }
      case 'font': {
        const font = fonts?.find((f) => f.id === id);
        if (font && await api.fonts.read(id)) {
          item.name = font.name;
          item.status = 'ok';
        }
        break;
      }
      case 'sound': {
        const sound = sounds?.events.find((e) => e.id === id);
        if (!id.startsWith('allay_user:')) item.source = i18next.t('mediaFlow.sources.stack');
        if (!sound) break;
        if (sound.packs?.length) item.source = sound.packs.join(' · ');
        else if (sound.origin === 'vanilla') item.source = i18next.t('mediaFlow.sources.vanilla');
        item.name = sound.names?.[i18next.language.startsWith('zh') ? 'zh-CN' : 'en'] || item.name;
        if (sound.state === 'remote') item.status = 'unverified';
        else if (sound.state === 'local') {
          item.status = 'ok';
          if (hint) {
            const digest = await soundHash(id);
            if (!digest) item.status = 'missing';
            else if (hint.hash !== digest) {
              item.status = 'changed';
              item.currentHash = digest;
            }
          }
        }
        break;
      }
      case 'shader': {
        const shader = shaders?.find((s) => s.id === id);
        item.name = shader?.name ?? data.shader?.name ?? item.name;
        if (shader && !shader.error) item.status = 'ok';
        break;
      }
      case 'template': {
        const template = templates?.find((t) => t.id + '@' + t.version === id && !t.baseMissing);
        if (template) {
          item.name = localize(template.manifest.name, i18next.language) + ' · ' + template.version;
          item.source = i18next.t(template.source === 'builtin' ? 'mediaFlow.sources.builtin' : 'mediaFlow.sources.template') + ' · ' + template.id;
          item.status = 'ok';
        }
        break;
      }
    }
    result.push(item);
  }
  return result;
}

let focus: (Pick<ProjectMediaRef, 'kind' | 'id'> & { layerId?: string }) | undefined;
export function openProjectMedia(item?: Pick<ProjectMediaRef, 'kind' | 'id'>, layerId?: string): void {
  focus = item ? { ...item, ...(layerId && { layerId }) } : undefined;
  useUiStore.getState().openDialog('projectMedia');
}

export function focusedMedia() {
  return focus;
}
