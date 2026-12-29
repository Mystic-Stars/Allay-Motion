// 普通工程和工程包共用无路径的版本记录。仅保存启用层的顺序、名称、版本和内容摘要。
import { isValidVersion, TemplateIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import type { ProjectData } from './project';
import { collectProjectMedia } from './project-media';

export const ArchiveHashSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const ArchiveNameSchema = z.string().min(1).max(200).refine((s) => !/[\\/:<>|?*"]/.test(s) && !/[\p{Cc}\p{Cf}]/u.test(s) && !/^\.+$/.test(s));
const TemplateRefSchema = z.strictObject({ id: TemplateIdSchema, version: z.string().max(64).refine(isValidVersion) });
export const ArchiveLockSchema = TemplateRefSchema.extend({ hash: ArchiveHashSchema.nullable() });
export const ArchiveStackSchema = z.strictObject({
  kind: z.enum(['vanilla', 'pack']), name: ArchiveNameSchema, version: z.union([ArchiveNameSchema, z.literal('')]),
  hash: ArchiveHashSchema.nullable(),
});
export type ArchiveLock = z.infer<typeof ArchiveLockSchema>;
export type ArchiveStack = z.infer<typeof ArchiveStackSchema>;
type Ref = z.infer<typeof TemplateRefSchema>;
export const lockKey = (ref: Ref) => ref.id + '@' + ref.version;

export const ProjectLockSchema = z.strictObject({
  formatVersion: z.literal(1),
  templates: z.array(ArchiveLockSchema.extend({
    /** 派生模板实际解析到的基模板、模板声明的内嵌模板。 */
    needs: z.array(TemplateRefSchema).max(65).optional(),
  })).max(512),
  /** 某次扫描失败时保留已有版本，不能把失败误认为空资源栈。 */
  stack: z.array(ArchiveStackSchema).max(256).nullable(),
}).refine(({ templates }) => {
  const keys = new Set(templates.map(lockKey));
  return keys.size === templates.length && templates.every((t) => t.needs?.every((r) => keys.has(lockKey(r))) ?? true);
});
export type ProjectLock = z.infer<typeof ProjectLockSchema>;
export type LockedTemplate = ProjectLock['templates'][number];

/** 工程直接引用的模板。动画标识用来生成模板，本身不属于已安装模板。 */
export function directTemplates(data: ProjectData): Ref[] {
  if (!data.animation) return [data.template];
  const refs = collectProjectMedia(data);
  const roots: Ref[] = [];
  if (data.assetSource && refs.some((r) => r.kind === 'asset')) roots.push(data.assetSource);
  for (const ref of refs) {
    if (ref.kind !== 'template') continue;
    const at = ref.id.lastIndexOf('@');
    roots.push({ id: ref.id.slice(0, at), version: ref.id.slice(at + 1) });
  }
  return roots;
}

/** 只保留当前工程仍能到达的记录。增删模板图层和调整图层顺序属于主动编辑。 */
export function relevantLocks(roots: readonly Ref[], templates: readonly LockedTemplate[]): LockedTemplate[] {
  const known = new Map(templates.map((t) => [lockKey(t), t]));
  const queue = [...roots];
  const used: LockedTemplate[] = [];
  for (const ref of queue) {
    const key = lockKey(ref);
    const entry = known.get(key);
    if (!entry) continue;
    used.push(entry);
    known.delete(key);
    if (entry.needs) queue.push(...entry.needs);
  }
  return used;
}

export type LockState = 'match' | 'changed' | 'missing' | 'added' | 'order' | 'unknown';
export type LockChange<T> = { state: LockState; before?: T; after?: T; from?: number; to?: number };
const status = (before: ArchiveLock | ArchiveStack, after: ArchiveLock | ArchiveStack): LockState =>
  before.version !== after.version ? 'changed'
    : !before.hash || !after.hash ? 'unknown'
    : before.hash === after.hash ? 'match' : 'changed';

/** 同名包先按内容匹配，同一来源只能对应一次。新增的层即使排在栈顶也会单独列出。 */
export function compareProjectLocks(before: ProjectLock, after: ProjectLock) {
  const templates: LockChange<LockedTemplate>[] = [];
  const remaining = new Map(after.templates.map((t) => [lockKey(t), t]));
  const previousKeys = new Set(before.templates.map(lockKey));
  for (const old of before.templates) {
    const current = remaining.get(lockKey(old))
      ?? [...remaining.values()].find((t) => t.id === old.id && !previousKeys.has(lockKey(t)));
    if (current) remaining.delete(lockKey(current));
    const state = !current || !current.hash ? 'missing' : status(old, current);
    templates.push({ before: old, after: current, state });
  }
  for (const current of remaining.values()) templates.push({ after: current, state: current.hash ? 'added' : 'missing' });

  const stack: LockChange<ArchiveStack>[] = [];
  const currentStack = after.stack;
  if (before.stack && currentStack) {
    const slots = new Map(currentStack.map((r, i) => [i, r]));
    const matched = new Map<number, number>();
    // 先把能按摘要找回的层全部配对，避免一个已变化的同名包抢占另一个包的位置。
    for (const exact of [true, false]) {
      for (const [index, old] of before.stack.entries()) {
        if (matched.has(index)) continue;
        const found = [...slots].find(([, r]) => r.kind === old.kind &&
          (exact ? !!old.hash && r.hash === old.hash : old.name === r.name || old.kind === 'vanilla'));
        if (!found) continue;
        matched.set(index, found[0]);
        slots.delete(found[0]);
      }
    }
    for (const [from, old] of before.stack.entries()) {
      const to = matched.get(from);
      const current = to === undefined ? undefined : currentStack[to];
      const state = current ? status(old, current) : 'missing';
      stack.push({ before: old, after: current, from, to, state: state === 'match' && from !== to ? 'order' : state });
    }
    for (const [to, r] of slots) stack.push({ after: r, state: 'added', to });
  } else stack.push({ state: 'unknown' });
  const issues = [...templates, ...stack].filter((row) => row.state !== 'match');
  return { templates, stack, issues };
}
