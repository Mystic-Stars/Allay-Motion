// 普通模板、图片原模板、子模板、派生模板实际解析到的基模板全部锁定确切版本。
// 缺依赖时仍可查看清单，无权以其它版本代替，也不从包中装入模板代码。
import { isValidVersion, sanitizeParams, TemplateIdSchema, type ParamDef } from '@allay/template-sdk';
import { ProjectDataSchema, type ProjectData } from '../../shared/project';
import { directTemplates, lockKey, type LockedTemplate } from '../../shared/project-lock';
import type { ArchiveLock, ArchiveReport, ArchiveStack } from '../../shared/project-archive';
import { collectProjectMedia, remapProjectMedia, withOfflineImages, type ProjectMediaRef } from '../../shared/project-media';
import type { TemplateService } from '../templates/service';
import { ArchiveFailure, type ArchiveEntry, type ArchiveManifest } from './archive-format';

export type ArchiveTemplates = Pick<TemplateService, 'read' | 'archiveHash'>;
const refKey = lockKey;

export async function resolveArchiveProject(input: ProjectData, templates: ArchiveTemplates, locale?: string) {
  let data = withOfflineImages(input);
  const root = data.animation ? null : await templates.read(data.template.id, data.template.version);
  const defs = root?.resolved.params;
  // 写包时将普通模板的本地化默认值和媒体依赖固定下来，保留旧工程里当前版本不认识的参数。
  if (defs && locale) data = ProjectDataSchema.parse({ ...data, params: { ...sanitizeParams(defs, {}, { locale }), ...data.params } });
  const refs = collectProjectMedia(data, defs);
  const graph = await templateLocks(data, templates, [], root);
  const locks = graph.map(({ id, version, hash }) => ({ id, version, hash }));
  return { data, defs, refs, locks, graph };
}

/** 普通保存只补新引用的记录。旧的派生关系也要保留，不能让重存工程默默接受新版基模板。 */
export async function templateLocks(data: ProjectData, templates: ArchiveTemplates, previous: readonly LockedTemplate[] = [],
  root?: Awaited<ReturnType<ArchiveTemplates['read']>>) {
  const pending = directTemplates(data);
  const previousByKey = new Map(previous.map((l) => [refKey(l), l]));
  const hashes = new Map<string, LockedTemplate>();
  for (const { id, version } of pending) {
    const key = refKey({ id, version });
    if (hashes.has(key)) continue;
    if (hashes.size >= 512) throw new ArchiveFailure('too-large');
    if (!TemplateIdSchema.safeParse(id).success || !isValidVersion(version)) throw new ArchiveFailure('invalid');
    const old = previousByKey.get(key);
    if (old) {
      hashes.set(key, old);
      if (old.needs) pending.push(...old.needs);
      continue;
    }
    const tpl = root && key === refKey(data.template) ? root : await templates.read(id, version);
    const hash = tpl ? await templates.archiveHash(id, version) : null;
    const item: LockedTemplate = { id, version, hash };
    hashes.set(key, item);
    if (!tpl) continue;
    const { codeFrom, manifest, templateLayers } = tpl.resolved;
    const needs = refKey(codeFrom) === key ? [] : [codeFrom];
    needs.push(...(templateLayers ?? manifest.templateLayers ?? []));
    if (needs.length) {
      item.needs = needs;
      pending.push(...needs);
    }
  }
  return [...hashes.values()];
}

export function compareTemplates(expected: ArchiveLock[], actual: ArchiveLock[]): ArchiveReport['templates'] {
  const known = new Map(actual.map((l) => [refKey(l), l.hash]));
  const seen = new Set<string>();
  const rows: ArchiveReport['templates'] = [];
  for (const lock of expected) {
    const key = refKey(lock);
    if (seen.has(key)) throw new ArchiveFailure('invalid');
    seen.add(key);
    const current = known.get(key);
    rows.push({ ...lock, state: !current ? 'missing' : current !== lock.hash ? 'changed' : 'match' });
  }
  if (actual.some((l) => !seen.has(refKey(l))) && rows.every((l) => l.state === 'match')) throw new ArchiveFailure('template');
  return rows;
}

export function compareStack(expected: ArchiveStack[], current: ArchiveStack[]) {
  const stack: ArchiveReport['stack'] = expected.map((layer, index) => {
    const actual = current[index];
    const matches = layer.hash && layer.kind === actual?.kind && layer.version === actual.version && actual.hash === layer.hash;
    const available = current.some((l) => l.kind === layer.kind && (l.name === layer.name || (l.hash && l.hash === layer.hash)));
    return { ...layer, state: matches ? 'match' : available ? 'changed' : 'missing' };
  });
  return { stack, stackMatches: stack.length === current.length && stack.every((l) => l.state === 'match') };
}

/** 结构物品栏有时还引用玩家皮肤。同一皮肤多处使用只列一次，勾选关联结构后才能额外携带。 */
export function inventorySkins(direct: ProjectMediaRef[], media: readonly ArchiveEntry[]) {
  const primary = new Set(direct.filter((r) => r.kind === 'skin').map((r) => r.id));
  const via = new Map<string, number[]>();
  for (const [index, entry] of media.entries()) {
    const skin = entry.inventory?.skin;
    if (entry.kind !== 'structure' || skin?.source !== 'user' || primary.has(skin.id)) continue;
    const parents = via.get(skin.id) ?? [];
    parents.push(index);
    via.set(skin.id, parents);
  }
  return [...via.keys()].sort().map((id) => {
    const parents = via.get(id)!;
    const ref: ProjectMediaRef = { kind: 'skin', id, uses: parents.map((index) => ({ label: media[index]!.name })) };
    return { ref, parents };
  });
}

/** 清单不能夹带工程没有用到的素材。也不允许把尚未转换的文件令牌藏到别的参数里。 */
export function checkArchiveReferences(manifest: ArchiveManifest, defs?: readonly ParamDef[]): ProjectMediaRef[] {
  const { data, media } = manifest;
  if (data.offlineImages || data.mediaHints || data.dependencyLock || (!data.animation && data.assetSource)) throw new ArchiveFailure('invalid');
  const refs = collectProjectMedia(data, defs);
  refs.push(...inventorySkins(refs, media).map((r) => r.ref));
  if (media.length !== refs.length || refs.some((r, i) => r.kind !== media[i]?.kind || r.id !== media[i]?.id)) throw new ArchiveFailure('invalid');
  const images = refs.filter((r) => r.kind === 'image').map(({ kind, id }) => ({ kind, id, nextId: '' }));
  if (/file:[a-fA-F0-9-]{36}/.test(JSON.stringify(remapProjectMedia(data, images, defs)))) throw new ArchiveFailure('invalid');
  return refs;
}
