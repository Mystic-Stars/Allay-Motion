// 资源栈依赖单列。它们由用户的游戏、启用的包或内嵌素材提供，不能与可打包的本机素材混在一起。
import { isResourceId, localize, type ParamDef } from '@allay/template-sdk';
import i18next from 'i18next';
import { coverDocuments } from '../../../shared/animation/cover-versions';
import { resolveShared } from '../../../shared/animation/resolve';
import type { ProjectData } from '../../../shared/project';
import type { ProjectMediaItem, ProjectMediaUse } from '../../../shared/project-media';
import { useResourceStore } from '../../stores/resourceStore';
import { useProjectStore } from '../../stores/projectStore';
import { activeMediaData } from './media';

type ResourceKind = 'block' | 'item' | 'texture' | 'font' | 'defaultSkin' | 'entity' | 'root';
export interface ResourceEntry {
  kind: 'resource';
  resourceKind: ResourceKind;
  id: string;
  name: string;
  uses: ProjectMediaUse[];
  source: string;
  status: ProjectMediaItem['status'];
  previewOnly?: boolean;
}
export type MediaEntry = ProjectMediaItem | ResourceEntry;
const resourceLabel = (key: string) => i18next.t(`mediaFlow.sources.${key}`);
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 只看明确存储的资源字段，不对脚本、字幕和标记做字符串搜索。 */
export function resourceReferences(data: ProjectData, params: readonly ParamDef[]): ResourceEntry[] {
  const rows = new Map<string, ResourceEntry>();
  const marked = new Set<string>();
  const add = (resourceKind: ResourceKind, name: string, use: ProjectMediaUse) => {
    if (!name || name === 'minecraft:air') return;
    const id = resourceKind + ':' + name;
    const stamp = JSON.stringify([id, use.key, use.layerId, use.coverVersion]);
    if (marked.has(stamp)) return;
    marked.add(stamp);
    const row: ResourceEntry = rows.get(id) ?? {
      kind: 'resource', resourceKind, id, name, source: resourceLabel('stack'),
      uses: [], status: 'unverified', ...(use.coverVersion && { previewOnly: true }),
    };
    row.uses.push(use);
    if (!use.coverVersion) delete row.previewOnly;
    rows.set(id, row);
  };
  const scan = (type: string | undefined, v: unknown, use: ProjectMediaUse) => {
    if ((type === 'block' || type === 'item') && typeof v === 'string' && isResourceId(v)) add(type, v, use);
    if (type === 'blockList' && Array.isArray(v)) for (const b of v) {
      if (object(b) && typeof b.id === 'string' && b.weight !== 0) add('block', b.id, use);
    }
    if (type === 'texture' && typeof v === 'string' && isResourceId(v) && !/^(file|asset|user-texture):/.test(v)) add('texture', v, use);
    if (type === 'font' && object(v) && typeof v.family === 'string' && !v.family.startsWith('user:')) add('font', v.family, use);
    if (type === 'skin' && object(v)) {
      if (v.source === 'preset') scan('texture', v.texture, use);
      if (v.source === 'default' && (v.model === 'wide' || v.model === 'slim')) add('defaultSkin', v.model, use);
    }
  };
  if (!data.animation) {
    add('root', data.template.id + '@' + data.template.version, { label: data.name });
    for (const def of params) scan(def.type, data.params[def.key], { key: def.key, label: localize(def.label, i18next.language) });
  } else for (const { slot, doc } of coverDocuments(data.animation)) {
    for (const layer of resolveShared(doc).layers) {
      const coverVersion = slot.slice(0, -1);
      const owner = data.animation.cover?.versions?.find((v) => v.id === coverVersion)?.name;
      const use = { layerId: layer.id, label: owner ? owner + ' · ' + layer.name : layer.name, ...(coverVersion && { coverVersion }) };
      if (layer.type === 'block') { scan('block', layer.block, use); scan('blockList', layer.repeat?.blocks, use); }
      if (layer.type === 'item') scan('item', layer.item, use);
      if (layer.type === 'image' && !layer.video) scan('texture', layer.image, use);
      if (layer.type === 'fx') { scan('texture', layer.texture, use); scan('block', layer.block, use); }
      if (layer.type === 'text') scan('font', layer.font ?? { family: 'minecraft:default' }, use);
      if (layer.type === 'entity') add('entity', layer.entity, use);
      if (layer.type === 'player') { scan('skin', layer.skin, use); scan('texture', layer.cape?.texture, use); }
      if (layer.type === 'entity' || layer.type === 'player') {
        const head = layer.armor?.head;
        for (const held of [layer.items?.mainHand, layer.items?.offHand, head && typeof head === 'object' && 'item' in head ? head.item : undefined]) {
          const id = typeof held === 'string' ? held : held?.id;
          if (id) scan('item', id.includes(':') ? id : 'minecraft:' + id, use);
          if (held && typeof held !== 'string') for (const tex of Object.values(held.textures ?? {})) scan('texture', tex, use);
        }
      }
      if (layer.type === 'template') for (const [key, value] of Object.entries(layer.params)) scan(layer.paramTypes[key], value, { ...use, key });
    }
  }
  return [...rows.values()];
}

export async function inspectResourceEntries(): Promise<ResourceEntry[]> {
  const data = activeMediaData();
  const template = useProjectStore.getState().template;
  if (!data || !template) return [];
  const rows = resourceReferences(data, template.params);
  const { resources, skins, templates } = window.allay;
  const stack = useResourceStore.getState().state;
  const byLayer = new Map(stack?.layers.map((layer) => [layer.id, layer]));
  const game = stack?.layers.find((l) => l.base);
  const vanilla = resourceLabel('vanilla') + (game ? ' · ' + game.name : '');
  const catalog = rows.some((r) => r.resourceKind === 'item' || r.resourceKind === 'block') ? await resources.catalog().catch(() => null) : null;
  const items = new Map(catalog?.items.map((i) => [i.id, i]));
  const blocks = new Map(catalog?.blocks.map((i) => [i.id, i]));
  const textures = rows.filter((r) => r.resourceKind === 'texture');
  for (let i = 0; i < textures.length; i += 4096) {
    const group = textures.slice(i, i + 4096);
    const exists = await resources.hasTextures(group.map((r) => r.name)).catch(() => null);
    if (exists) group.forEach((r, j) => { r.status = exists[j] ? 'ok' : 'missing'; });
  }
  for (const row of rows) {
    const type = row.resourceKind;
    if (type === 'item' || type === 'block') {
      const info = (type === 'item' ? items : blocks).get(row.name);
      if (info) {
        const layer = byLayer.get(info.layer);
        row.source = layer?.name ?? resourceLabel(info.origin === 'pack' ? 'stack' : info.origin);
        row.status = 'ok';
      }
      // 不在清单中不代表引擎无法用旧版兼容逻辑画出，不把缺少登记误报成文件丢失。
    } else if (type === 'font') {
      if (row.name.startsWith('embedded:') || row.name === 'system:sans') {
        row.source = resourceLabel(row.name === 'system:sans' ? 'system' : 'builtin');
        row.status = 'ok';
      } else {
        const providers = await resources.fontProviders(row.name).catch(() => null);
        if (providers) row.status = 'ok';
      }
    } else if (type === 'defaultSkin') {
      row.source = vanilla;
      if (skins) row.status = await skins.readDefault(row.name === 'slim' ? 'slim' : 'wide').catch(() => null) ? 'ok' : 'missing';
      row.name = i18next.t(row.name === 'slim' ? 'mediaFlow.resource.slim' : 'mediaFlow.resource.wide');
    } else if (type === 'root') {
      const entry = (await templates.list()).find((t) => t.id === data.template.id && t.version === data.template.version);
      if (entry) {
        row.source = resourceLabel(entry.source === 'builtin' ? 'builtin' : 'template');
        row.status = entry.baseMissing ? 'missing' : 'ok';
      } else row.status = 'missing';
    } else if (type === 'entity') {
      row.source = resourceLabel('rig');
      row.status = 'ok';
    }
  }
  return rows;
}
