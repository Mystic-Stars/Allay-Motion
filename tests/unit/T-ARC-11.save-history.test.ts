import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ProjectFileSchema, type ProjectData } from '../../apps/desktop/src/shared/project';

let dir: string;
const service = () => new ProjectService({ userDataDir: dir, grants: new FileGrants(), log: createLogger(null, false), appVersion: '0.8.0' });
const data = (cols: number): ProjectData => ({
  name: 'Sample', template: { id: 'allay.builtin.block-wipe', version: '1.0.0' }, params: { cols },
  resourceHint: [], preview: { background: 'checker' }, output: { width: 1920, height: 1080, fps: 60 },
  export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: '#00FF00' },
});
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'allay-versions-')); });
afterEach(async () => rm(dir, { recursive: true, force: true }));

it('T-ARC-11 覆盖前保存旧版；重开按时间倒序列出，只能作为新副本打开，不串工程', async () => {
  const svc = service();
  const path = join(dir, 'a.allay');
  const b = join(dir, 'b.allay');
  const other = { ...data(1), animation: newAnimationDoc('B') };
  for (let i = 0; i <= 12; i++) expect(await svc.saveTo(path, data(i))).toMatchObject({ ok: true });
  await svc.saveTo(path, data(12));
  await svc.saveTo(b, other);
  await svc.saveTo(b, data(4));
  const fresh = service();
  const a = await fresh.openPath(path);
  const openedB = await fresh.openPath(b);
  if (a.canceled || !a.ok || openedB.canceled || !openedB.ok) throw new Error('open');
  const history = await fresh.versions(a.handle);
  expect(history).toHaveLength(10);
  expect(history.every((v) => v.kind === 'template')).toBe(true);
  expect(await fresh.versions(openedB.handle)).toMatchObject([{ kind: 'animation' }]);
  expect(await fresh.versions('unknown')).toEqual([]);
  const id = history[0]!.id;
  expect(await fresh.openVersion(openedB.handle, id)).toEqual({ ok: false, error: 'missing' });
  expect(await fresh.openVersion(a.handle, '../b.allay')).toEqual({ ok: false, error: 'missing' });
  expect(await fresh.openVersion(a.handle, id)).toMatchObject({ ok: true, handle: null, name: null, data: { params: { cols: 11 } } });
  expect(await fresh.openVersion(a.handle, history[9]!.id)).toMatchObject({ data: { params: { cols: 2 } } });
  expect(ProjectFileSchema.parse(JSON.parse(await readFile(path, 'utf8'))).params).toEqual({ cols: 12 });
});

it('T-ARC-11 备份目录不可写或原文件已损坏时，不覆盖用户的任何数据', async () => {
  const svc = service();
  const path = join(dir, 'original.allay');
  const blocked = join(dir, 'project-history');
  await svc.saveTo(path, data(1));
  const original = await readFile(path);
  await writeFile(blocked, 'blocked');
  expect(await svc.saveTo(path, data(2))).toEqual({ ok: false, error: 'backup-failed' });
  expect(await readFile(path)).toEqual(original);
  await rm(blocked);
  await mkdir(blocked);
  await writeFile(path, '{');
  expect(await svc.saveTo(path, data(3))).toEqual({ ok: false, error: 'backup-failed' });
  expect(await readFile(path, 'utf8')).toBe('{');
});
