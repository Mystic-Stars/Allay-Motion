// 版本核对只读本机已启用的来源，不使用工程里写的资源名称找文件。
import { ProjectLockSchema, type ArchiveStack, type ProjectLock } from '../../shared/project-lock';
import type { ProjectData } from '../../shared/project';
import type { ResourceService } from '../resources/service';
import { templateLocks, type ArchiveTemplates } from './archive-locks';

export interface LockSource {
  templates: ArchiveTemplates;
  resources: Pick<ResourceService, 'archiveStack'> & Partial<Pick<ResourceService, 'resourceStamp'>>;
}
interface CachedStack {
  stamp: string;
  loading: boolean;
  value: Promise<ArchiveStack[]>;
}
const stacks = new WeakMap<LockSource['resources'], CachedStack>();

/** 同一资源栈同时只扫一份。重开工程或点刷新时，仍复核元数据恰好相同的内容变更。 */
function readStack(resources: LockSource['resources'], fresh: boolean): Promise<ArchiveStack[]> {
  const stamp = resources.resourceStamp ?? '';
  const cached = stacks.get(resources);
  if (cached && cached.stamp === stamp && (cached.loading || !fresh)) return cached.value;
  const entry: CachedStack = { stamp, loading: true, value: resources.archiveStack() };
  stacks.set(resources, entry);
  void entry.value.then((result) => {
    entry.loading = false;
    if (result.some((s) => !s.hash) && stacks.get(resources) === entry) stacks.delete(resources);
  }, () => {
    if (stacks.get(resources) === entry) stacks.delete(resources);
  });
  return entry.value;
}

export async function projectLock(data: ProjectData, source: LockSource, mode: 'save' | 'check' | 'refresh'): Promise<ProjectLock> {
  const previous = mode === 'save' ? data.dependencyLock : undefined;
  const [templates, stack] = await Promise.all([
    templateLocks(data, source.templates, previous?.templates),
    previous ? previous.stack : readStack(source.resources, mode === 'refresh').catch(() => null),
  ]);
  return ProjectLockSchema.parse({ formatVersion: 1, templates, stack });
}
