import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExportQueueStore } from '../../apps/desktop/src/main/export/queue-store';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { MAX_BATCH, QueueItemsSchema } from '../../apps/desktop/src/shared/export-queue';

const scope = { id: 'allay.builtin.block-wipe', version: '1.0.0', project: 'Episode 3' };
const item = { output: { width: 1920, height: 1080, fps: 60 }, preset: 'png-sequence', quality: 'draft', resume: true, fileName: 'first', key: '#00FF00', shutterAngle: 180 };
const items = QueueItemsSchema.parse([item, { ...item, range: { first: 2, last: 6 }, params: { title: 'Test' }, fileName: 'second' }]);
let folder: string;
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'queue-draft-')); });
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

describe('T-EXP-QUEUE-STORE 本机队列', () => {
  it('重开保留进度，拒绝越步或延迟到达的旧回执，其他工程不共享队列', async () => {
    const store = new ExportQueueStore(folder);
    const saved = await store.run({ kind: 'save', scope, items, replaces: null });
    if (!saved.ok || !saved.draft) throw new Error('queue was not saved');
    const { key } = saved.draft;
    expect(await store.run({ kind: 'read', scope: { ...scope, project: 'Other' } })).toEqual({ ok: true, draft: null });
    expect(await store.run({ kind: 'advance', scope, key, next: 2 })).toEqual({ ok: false, code: 'conflict' });
    expect(await store.run({ kind: 'advance', scope, key, next: 1 })).toMatchObject({ ok: true, draft: { next: 1 } });
    const restarted = new ExportQueueStore(folder);
    expect(await restarted.run({ kind: 'read', scope })).toMatchObject({ ok: true, draft: { key, next: 1, items } });
    const updated = await restarted.run({ kind: 'save', scope, items, replaces: key });
    if (!updated.ok || !updated.draft) throw new Error('queue was not updated');
    expect(updated.draft.key).not.toBe(key);
    expect(await restarted.run({ kind: 'advance', scope, key, next: 2 })).toEqual({ ok: false, code: 'conflict' });
    expect(await restarted.run({ kind: 'remove', scope, key })).toEqual({ ok: false, code: 'conflict' });
    expect(await restarted.run({ kind: 'remove', scope, key: updated.draft.key })).toEqual({ ok: true, draft: null });
    expect(await restarted.run({ kind: 'read', scope })).toEqual({ ok: true, draft: null });
  });

  it('只在固定目录按摘要存储，不接受路径、隐藏文档、临时文件引用或超限队列', async () => {
    const argument = IPC_ARGS['export:queue'];
    expect(argument.safeParse([{ kind: 'save', scope, items, replaces: null }]).success).toBe(true);
    for (const bad of [
      { ...item, fileName: '../escape' }, { ...item, path: 'other' },
      { ...item, params: { nested: { pic: 'file:' + randomUUID() } } },
      { ...item, params: { animationSource: '{ ... }' } },
      { ...item, output: { ...item.output, height: 721 } },
    ]) expect(argument.safeParse([{ kind: 'save', scope, items: [bad], replaces: null }]).success).toBe(false);
    expect(QueueItemsSchema.safeParse(Array.from({ length: MAX_BATCH + 1 }, () => item)).success).toBe(false);
    const store = new ExportQueueStore(folder);
    await store.run({ kind: 'save', scope, items, replaces: null });
    const files = await readdir(join(folder, 'export-queues'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[a-f0-9]{64}\.json$/);
    const path = join(folder, 'export-queues', files[0]!);
    expect(await readFile(path, 'utf8')).not.toContain(scope.project);
    await writeFile(path, '{');
    expect(await store.run({ kind: 'read', scope })).toEqual({ ok: false, code: 'invalid' });
  });
});
