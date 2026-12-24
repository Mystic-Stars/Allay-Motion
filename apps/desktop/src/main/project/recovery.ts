// 崩溃恢复（docs/decisions.md“关窗口不丢工作”）：有改动没保存时，工程的一份副本放在 userData/recovery/。
// current.json 是这次运行写的；previous.json 是上次没有正常退出留下的，等用户决定要不要恢复。
// 两份分开放，用户还没回答时新的改动也不会盖掉旧的。写入先落盘到临时文件再改名，断电、强杀都不会留下半个文件。
import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_PROJECT_BYTES } from '../../shared/project';
import { replaceByRename } from '../atomic-write';
import type { Logger } from '../logger';
import { writeJsonAtomic } from '../settings-store';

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
  private readonly previous: string;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    userDataDir: string,
    private readonly log: Logger,
  ) {
    this.current = join(userDataDir, 'recovery', 'current.json');
    this.previous = join(userDataDir, 'recovery', 'previous.json');
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** 页面（重新）开始加载：现有的 current 是上一个页面没来得及清掉的，转成等用户决定的那份 */
  rotate(): Promise<void> {
    return this.serial(async () => {
      await replaceByRename(this.current, this.previous).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') this.log.warn('recovery', 'rotate failed', { error: String(error) });
      });
    });
  }

  write(path: string | null, project: unknown): Promise<void> {
    return this.serial(async () => {
      if (this.closed) return;
      try {
        await writeJsonAtomic(this.current, { formatVersion: 1, savedAt: new Date().toISOString(), path, project }, { durable: true });
      } catch (error) {
        this.log.warn('recovery', 'write failed', { error: String(error) });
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

  /** 上次留下的那份；没有、读不懂时为 null */
  readPrevious(): Promise<RecoveryFile | null> {
    return this.serial(async () => {
      try {
        const info = await stat(this.previous);
        // 恢复文件比工程文件多一层外壳
        if (!info.isFile() || info.size > MAX_PROJECT_BYTES * 2) throw new Error('bad size');
        return RecoveryFileSchema.parse(JSON.parse(await readFile(this.previous, 'utf8')));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn('recovery', 'previous copy is unreadable', { error: String(error) });
        return null;
      }
    });
  }

  discardPrevious(): Promise<void> {
    return this.serial(() => this.remove(this.previous));
  }

  private async remove(file: string): Promise<void> {
    await rm(file, { force: true }).catch((error: unknown) => this.log.warn('recovery', 'remove failed', { error: String(error) }));
  }
}
