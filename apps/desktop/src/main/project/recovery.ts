// 崩溃恢复（docs/decisions.md“关窗口不丢工作”）：有改动没保存时，工程的一份副本放在 userData/recovery/。
// current.json 是这次运行写的；previous.json 是上次没有正常退出留下的，等用户决定要不要恢复。
// 两份分开放，用户还没回答时新的改动也不会盖掉旧的。写入先落盘到临时文件再改名，断电、强杀都不会留下半个文件。
import { lstat, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_PROJECT_BYTES, ProjectFileSchema } from '../../shared/project';
import { errorCode, replaceByRename } from '../atomic-write';
import type { Logger } from '../logger';
import { jsonText, writeJsonAtomic } from '../settings-store';

const RecoveryFileSchema = z.object({
  formatVersion: z.literal(1),
  savedAt: z.iso.datetime(),
  /** 工程原来的文件；还没存过的是 null */
  path: z.string().min(1).max(4096).nullable(),
  /** 和 .allay 同一种内容，由 ProjectService 校验 */
  project: z.unknown(),
});
export type RecoveryFile = z.infer<typeof RecoveryFileSchema>;

export class RecoveryStore {
  private readonly current: string;
  private readonly pending: string[];
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    userDataDir: string,
    private readonly log: Logger,
  ) {
    this.current = join(userDataDir, 'recovery', 'current.json');
    this.pending = ['previous.json', 'earlier-1.json', 'earlier-2.json'].map((name) => join(userDataDir, 'recovery', name));
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** 先确认新副本完整。上一次按 Esc 保留的版本在又一次异常退出后仍应能找到。 */
  rotate(): Promise<void> {
    return this.serial(async () => {
      if (!(await this.read(this.current))) return;
      try {
        // 没有更早文件时不动旧槽位；先腾出首位，改名中断也能依次向后查找。
        let vacant = 0;
        while (vacant < this.pending.length - 1 && await this.read(this.pending[vacant]!)) vacant++;
        for (let i = vacant; i > 0; i--) await replaceByRename(this.pending[i - 1]!, this.pending[i]!);
        await replaceByRename(this.current, this.pending[0]!);
      } catch (error) {
        this.log.warn('recovery', 'rotate failed', { error: errorCode(error) });
      }
    });
  }

  write(path: string | null, project: unknown): Promise<void> {
    return this.serial(async () => {
      if (this.closed) return;
      try {
        const copy = { formatVersion: 1, savedAt: new Date().toISOString(), path, project };
        if (Buffer.byteLength(jsonText(copy)) > MAX_PROJECT_BYTES * 2) throw new RangeError('recovery too large');
        await writeJsonAtomic(this.current, copy, { durable: true });
      } catch (error) {
        this.log.warn('recovery', 'write failed', { error: errorCode(error) });
        // 调用方只有在新副本落盘后才可以清掉旧副本。不要把本机路径带进 IPC。
        throw new Error('recovery-write-failed', { cause: error });
      }
    });
  }

  clear(): Promise<void> {
    return this.serial(() => this.remove(this.current));
  }

  /** 应用要退出了：keep 为假时清掉这次运行的副本；之后迟到的写入一律忽略 */
  close(keep: boolean): Promise<void> {
    return this.serial(async () => {
      this.closed = true;
      if (!keep) await this.remove(this.current);
    });
  }

  private async read(file: string): Promise<RecoveryFile | null> {
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > MAX_PROJECT_BYTES * 2) throw new Error('bad size');
      const copy = RecoveryFileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
      return ProjectFileSchema.safeParse(copy.project).success ? copy : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn('recovery', 'copy is unreadable', { error: errorCode(error) });
      return null;
    }
  }

  private async newest() {
    for (const file of this.pending) {
      const copy = await this.read(file);
      if (copy) return { copy, file };
    }
    return null;
  }

  readPrevious(): Promise<RecoveryFile | null> {
    return this.serial(async () => (await this.newest())?.copy ?? null);
  }

  discardPrevious(): Promise<void> {
    return this.serial(async () => {
      const found = await this.newest();
      if (found) await this.remove(found.file);
    });
  }

  private async remove(file: string): Promise<void> {
    await rm(file, { force: true }).catch((error: unknown) => this.log.warn('recovery', 'remove failed', { error: String(error) }));
  }
}
