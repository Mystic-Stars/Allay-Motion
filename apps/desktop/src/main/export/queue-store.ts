import { createHash, randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_QUEUE_BYTES, QueueDraftSchema, QueueOperationSchema, QueueResultSchema, type QueueDraft, type QueueOperation, type QueueResult } from '../../shared/export-queue';
import { jsonText, writeJsonAtomic } from '../settings-store';

/** 一个工程名和模板版本对应一份本机方案。只存明确保存的输出设置，重开后由用户选择是否继续。 */
export class ExportQueueStore {
  private tail = Promise.resolve();

  constructor(private readonly root: string) {}

  run(request: QueueOperation): Promise<QueueResult> {
    const job = this.tail.then(() => this.apply(QueueOperationSchema.parse(request)));
    this.tail = job.then(() => undefined, () => undefined);
    return job.then((value) => QueueResultSchema.parse(value), () => ({ ok: false, code: 'io' } as const));
  }

  private async apply(request: QueueOperation): Promise<QueueResult> {
    const name = createHash('sha256').update(JSON.stringify(request.scope)).digest('hex');
    const file = join(this.root, 'export-queues', name + '.json');
    let draft: QueueDraft | null = null;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_QUEUE_BYTES) return { ok: false, code: 'invalid' };
      const result = QueueDraftSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
      if (!result.success) return { ok: false, code: 'invalid' };
      draft = result.data;
    } catch (error) {
      if (error instanceof SyntaxError) return { ok: false, code: 'invalid' };
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (request.kind === 'read') return { ok: true, draft };
    // 旧对话框、迟到的完成回执均不得覆盖用户刚保存的新版本。
    if (request.kind === 'save') {
      if ((draft?.key ?? null) !== request.replaces) return { ok: false, code: 'conflict' };
      draft = { formatVersion: 1, key: randomUUID(), savedAt: new Date().toISOString(), items: request.items, next: 0 };
    } else {
      if (!draft || draft.key !== request.key) return { ok: false, code: 'conflict' };
      if (request.kind === 'remove') {
        await rm(file, { force: true });
        return { ok: true, draft: null };
      }
      if (request.next > draft.items.length || request.next !== draft.next + 1) return { ok: false, code: 'conflict' };
      draft.next = request.next;
    }
    if (Buffer.byteLength(jsonText(draft)) > MAX_QUEUE_BYTES) return { ok: false, code: 'invalid' };
    await writeJsonAtomic(file, QueueDraftSchema.parse(draft), { durable: true });
    return { ok: true, draft };
  }
}
