// T-ARC-LOCK 普通工程保存、重开、历史和恢复文件的无路径依赖记录。
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { RecoveryStore } from '../../apps/desktop/src/main/project/recovery';
import { projectLock, type LockSource } from '../../apps/desktop/src/main/project/project-lock';
import { TemplateService } from '../../apps/desktop/src/main/templates/service';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ProjectDataSchema, ProjectFileSchema, type ProjectData } from '../../apps/desktop/src/shared/project';
import { compareProjectLocks, lockKey, ProjectLockSchema, type ArchiveStack, type ProjectLock } from '../../apps/desktop/src/shared/project-lock';
import { BASE_CODE, baseManifest, derivedManifest } from './helpers/template-fixtures';

const log = createLogger(null, false);
const base = { id: 'user.test.base', version: '1.2.0' };
const derived = { id: 'user.test.derived', version: '1.0.0' };
const child = { id: 'user.test.child', version: '1.0.0' };
const layer = (id: string, hash: string, version = '23'): ArchiveStack => ({ kind: 'pack', name: id, version, hash: hash.repeat(64) });
const lock = (stack: ArchiveStack[] | null): ProjectLock => ({ formatVersion: 1, stack, templates: [] });
const project = (patch: Partial<ProjectData> = {}): ProjectData => ProjectDataSchema.parse({
  name: 'Demo', template: derived, params: { size: 5 }, resourceHint: ['pack:Pack'],
  output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
  preview: { background: 'checker' }, ...patch,
});
let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'am-lock-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); });
async function put(ref: typeof base, manifest: unknown, code?: string) {
  const root = join(dir, 'templates', ref.id, ref.version);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  if (code) await writeFile(join(root, 'template.js'), code);
}
async function installed() {
  const templates = new TemplateService({ appVersion: '1.0.0', builtinDir: join(dir, 'empty'), log, userDataDir: dir });
  await templates.init();
  return templates;
}
function store(lockSource: LockSource, recovery?: RecoveryStore) {
  return new ProjectService({ appVersion: '1.0.0', log, userDataDir: dir, grants: new FileGrants(), lockSource, recovery });
}

describe('T-ARC-LOCK 版本记录', () => {
  it('T-ARC-LOCK-1 相同版本的子模板换代码、派生基模板升级、资源同名换内容时，重存、恢复、历史仍能取回原指纹', async () => {
    await put(base, baseManifest({ templateLayers: [child] }), BASE_CODE);
    await put(derived, derivedManifest());
    await put(child, baseManifest(child), BASE_CODE);
    const archiveStack = vi.fn(async () => [layer('Pack', 'a')]);
    const source = { templates: await installed(), resources: { archiveStack, resourceStamp: 'v1' } };
    const first = store(source);
    const file = join(dir, 'one.allay');
    const saved = await first.saveTo(file, project());
    if (saved.canceled || !saved.ok || !saved.dependencyLock) throw new Error('没有生成版本记录');
    expect(saved.dependencyLock.templates.map(lockKey)).toEqual([lockKey(derived), lockKey(base), lockKey(child)]);
    expect(saved.dependencyLock.stack).toEqual([layer('Pack', 'a')]);
    expect(JSON.stringify(saved.dependencyLock)).not.toContain(dir);
    const newer = { ...base, version: '1.3.0' };
    await put(newer, baseManifest({ ...newer, templateLayers: [child] }), BASE_CODE);
    await put(child, baseManifest(child), BASE_CODE + '\n// revised');
    source.templates = await installed();
    source.resources.resourceStamp = 'v2';
    archiveStack.mockResolvedValue([layer('Pack', 'b')]);
    const recovery = new RecoveryStore(dir, log);
    const second = store(source, recovery);
    const opened = await second.openPath(file);
    if (opened.canceled || !opened.ok) throw new Error('打开失败');
    const actual = await projectLock(opened.data, source, 'refresh');
    const comparison = compareProjectLocks(saved.dependencyLock, actual);
    expect(comparison.templates.map((v) => v.state)).toEqual(['match', 'changed', 'changed']);
    expect(comparison.templates[1]?.after?.version).toBe('1.3.0');
    expect(comparison.stack[0]?.state).toBe('changed');
    const edited = { ...opened.data, params: { size: 7 } };
    expect(await second.saveTo(file, edited)).toMatchObject({ ok: true, dependencyLock: saved.dependencyLock });
    expect(ProjectFileSchema.parse(JSON.parse(await readFile(file, 'utf8'))).dependencyLock).toEqual(saved.dependencyLock);
    await second.writeRecovery(opened.handle, edited);
    expect(JSON.parse(await readFile(join(dir, 'recovery', 'current.json'), 'utf8')).project.dependencyLock).toEqual(saved.dependencyLock);
    const versions = await second.versions(opened.handle);
    expect(await second.openVersion(opened.handle, versions[0]!.id)).toMatchObject({ ok: true, data: { dependencyLock: saved.dependencyLock } });
    expect(archiveStack).toHaveBeenCalledTimes(2);
  });

  it('T-ARC-LOCK-2 相同资源栈并发只扫一次，刷新强制重新读，之前锁定的工程普通保存不重新扫描', async () => {
    const archiveStack = vi.fn(async () => [layer('Pack', 'a')]);
    const source = { resources: { resourceStamp: 'abc', archiveStack }, templates: await installed() };
    const data = project({ animation: newAnimationDoc('test') });
    const [a, b] = await Promise.all([projectLock(data, source, 'save'), projectLock(data, source, 'check')]);
    expect(a).toEqual(b);
    expect(archiveStack).toHaveBeenCalledTimes(1);
    archiveStack.mockResolvedValue([layer('Pack', 'b')]);
    expect(await projectLock(data, source, 'check')).toEqual(a);
    expect((await projectLock(data, source, 'refresh')).stack).toEqual([layer('Pack', 'b')]);
    source.resources.resourceStamp = 'next';
    expect(await projectLock({ ...data, dependencyLock: a }, source, 'save')).toEqual(a);
    expect(archiveStack).toHaveBeenCalledTimes(2);
    await projectLock(data, source, 'check');
    expect(archiveStack).toHaveBeenCalledTimes(3);
  });

  it('T-ARC-LOCK-3 增删模板图层时只增删相关记录，保留仍用到的子模板原始摘要和确切版本', async () => {
    await put(base, baseManifest(), BASE_CODE);
    await put(child, baseManifest(child), BASE_CODE);
    const source = { resources: { archiveStack: async () => [] }, templates: await installed() };
    const make = (refs: (typeof base)[], dependencyLock?: ProjectLock) => ProjectDataSchema.parse({
      ...project(), dependencyLock, animation: {
        ...newAnimationDoc('Layers'), layers: refs.map((template, i) => ({ type: 'template', id: 'item-' + i, name: 'Item ' + i, props: {}, template })),
      },
    });
    const previous = await projectLock(make([base, child, child]), source, 'save');
    expect(previous.templates.map(lockKey)).toEqual([lockKey(base), lockKey(child)]);
    await put(child, baseManifest(child), BASE_CODE + '\n// changed');
    source.templates = await installed();
    const edited = make([child], previous);
    expect((await projectLock(edited, source, 'save')).templates).toEqual([previous.templates[1]]);
    expect((await projectLock(edited, source, 'check')).templates[0]?.hash).not.toBe(previous.templates[1]?.hash);
    const absent = { id: 'user.missing.item', version: '1.0.0' };
    expect((await projectLock(make([child, absent], previous), source, 'save')).templates.at(-1)).toEqual({ ...absent, hash: null });
  });

  it('T-ARC-LOCK-4 同名包重排、缺失、新增、未核验和旧版基底都能区分', () => {
    const a = layer('Pack', 'a'), b = layer('Pack', 'b');
    const vanilla: ArchiveStack = { ...layer('Version', 'c', '1.20'), kind: 'vanilla' };
    const before = lock([vanilla, a, b]);
    expect(compareProjectLocks(before, lock([vanilla, b, a])).stack.map((v) => v.state)).toEqual(['match', 'order', 'order']);
    const changed = compareProjectLocks(before, lock([{ ...vanilla, name: 'New', version: '1.21' }, b, layer('Extra', 'e')]));
    expect(changed.stack.map((v) => v.state)).toEqual(['changed', 'missing', 'order', 'added']);
    expect(compareProjectLocks(lock([]), lock([a])).stack[0]?.state).toBe('added');
    expect(compareProjectLocks(lock([a]), lock([{ ...a, hash: null }])).stack[0]?.state).toBe('unknown');
    expect(compareProjectLocks(before, lock(null)).stack[0]?.state).toBe('unknown');
  });

  it('T-ARC-LOCK-5 不接受路径、未授权字段、重复版本、指向锁之外的依赖或非法指纹，旧工程无锁仍能读取', () => {
    const baseData = project();
    expect(ProjectFileSchema.parse({ formatVersion: 1, ...baseData }).dependencyLock).toBeUndefined();
    const tpl = { ...child, hash: 'a'.repeat(64) };
    for (const bad of [
      lock([layer('../secret', 'a')]), lock([layer('Pack', 'a', 'C:/hidden')]),
      { ...lock([]), templates: [tpl, tpl] }, { ...lock([]), templates: [{ ...tpl, needs: [base] }] },
      { ...lock([]), templates: [{ ...tpl, version: '../x' }] }, { ...lock([]), templates: [{ ...tpl, hash: 'no' }] },
      { ...lock([]), path: 'external' },
    ]) {
      expect(ProjectLockSchema.safeParse(bad).success).toBe(false);
      expect(IPC_ARGS['project:archive'].safeParse([{ action: 'dependencies', data: { ...baseData, dependencyLock: bad }, refresh: true }]).success).toBe(false);
    }
    expect(IPC_ARGS['project:archive'].safeParse([{ action: 'dependencies', data: baseData, refresh: false }]).success).toBe(true);
  });

  it('T-ARC-LOCK-6 无权读取的资源盘不阻止保存，也不冒充空资源栈', async () => {
    const source = { templates: await installed(), resources: { archiveStack: async () => { throw new Error('unreadable'); } } };
    const svc = store(source);
    expect(await svc.saveTo(join(dir, 'safe.allay'), project({ animation: newAnimationDoc('Safe') }))).toMatchObject({ ok: true, dependencyLock: { stack: null } });
  });
});
