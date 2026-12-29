// 崩溃恢复（docs/decisions.md“关窗口不丢工作”）：有改动没保存时，工程的一份副本放在 userData/recovery/。
// current.json 是这次运行写的；previous.json 是上次没有正常退出留下的，等用户决定要不要恢复。
// 两份分开放，用户还没回答时新的改动也不会盖掉旧的。写入先落盘到临时文件再改名，断电、强杀都不会留下半个文件。
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import { MAX_PROJECT_BYTES, ProjectFileSchema, RecoveryListSchema, projectKind, type RecoveryInfo } from '../../shared/project';
import { errorCode, replaceByRename } from '../atomic-write';
import type { Logger } from '../logger';
import { jsonText, writeJsonAtomic } from '../settings-store';

const RecoveryFileSchema = z.object({
  formatVersion: z.literal(1),
  savedAt: z.iso.datetime(),
  /** 工程原来的文件；还没存过的是 null */
  path: z.string().min(1).max(4096).nullable(),
  project: ProjectFileSchema,
});
export type RecoveryFile = z.infer<typeof RecoveryFileSchema>;

export class RecoveryStore {
  private readonly current: string;
  private readonly pending: string[];
  private readonly handles = new Map<string, { id: string; fingerprint: string }>();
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
      this.handles.clear();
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

  private async read(file: string) {
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > MAX_PROJECT_BYTES * 2) throw new Error('bad size');
      const bytes = await readFile(file);
      const copy = RecoveryFileSchema.parse(JSON.parse(bytes.toString('utf8')));
      // 文件可能换过，名称和写入时间也可能完全相同。内容指纹只留在主进程。
      const fingerprint = [info.dev, info.ino, info.ctimeMs, createHash('sha256').update(bytes).digest('hex')].join(':');
      return { copy, fingerprint };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn('recovery', 'copy is unreadable', { error: errorCode(error) });
      return null;
    }
  }

  /** 按槽位顺序查找，坏记录不遮住更旧的好稿。启动提示只读第一份。 */
  listPrevious(latestOnly = false): Promise<RecoveryInfo[]> {
    return this.serial(async () => {
      const entries: RecoveryInfo[] = [];
      for (const file of this.pending) {
        const record = await this.read(file);
        if (!record) {
          this.handles.delete(file);
          continue;
        }
        const { copy, fingerprint } = record;
        const previous = this.handles.get(file);
        const id = previous?.fingerprint === fingerprint ? previous.id : randomUUID();
        this.handles.set(file, { id, fingerprint });
        const label = copy.path ? basename(copy.path, extname(copy.path)) : copy.project.name;
        const name = (label.split(/[\\/]/).at(-1) ?? '').replace(/[\r\n\0]/g, '').slice(0, 255);
        entries.push({ id, name, kind: projectKind(copy.project), savedAt: copy.savedAt });
        if (latestOnly) break;
      }
      return RecoveryListSchema.parse(entries);
    });
  }

  /** 只在固定目录下重读发出编号的那一份。过期编号不能退回去操作当前最新记录。 */
  private async find(id: string) {
    const file = this.pending.find((slot) => this.handles.get(slot)?.id === id);
    if (!file) return null;
    const record = await this.read(file);
    if (!record || record.fingerprint !== this.handles.get(file)?.fingerprint) {
      this.handles.delete(file);
      return null;
    }
    return { file, copy: record.copy };
  }

  readPrevious(id: string): Promise<RecoveryFile | null> {
    return this.serial(async () => (await this.find(id))?.copy ?? null);
  }

  discardPrevious(id: string): Promise<boolean> {
    return this.serial(async () => {
      const found = await this.find(id);
      if (!found) return false;
      try {
        await rm(found.file);
        this.handles.delete(found.file);
        return true;
      } catch (error) {
        this.log.warn('recovery', 'discard failed', { error: errorCode(error) });
        return false;
      }
    });
  }

  private async remove(file: string): Promise<void> {
    await rm(file, { force: true }).catch((error: unknown) => this.log.warn('recovery', 'remove failed', { error: String(error) }));
  }
}
