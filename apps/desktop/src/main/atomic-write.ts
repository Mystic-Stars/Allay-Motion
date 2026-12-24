// 替换磁盘上的文件：先写临时文件，再改名盖上去。
// Windows 上，目标正被读取时（自己的模板监视器、杀毒、索引）改名会报 EPERM，读完就好（docs/decisions.md“更新模板时偶发 io 错误”）。
import { randomBytes } from 'node:crypto';
import { copyFile, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** 目标被短暂占用时隔多久再试（毫秒），一共不到 2 秒。真的没有权限时也只多等这么久 */
export const RENAME_RETRY_MS: readonly number[] = [10, 20, 40, 80, 160, 320, 500, 500];
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** 系统错误码和出错的调用，例如 “EPERM rename”。写日志用：错误的原文里有本机路径 */
export function errorCode(error: unknown): string {
  const { code, syscall } = (error ?? {}) as { code?: unknown; syscall?: unknown };
  if (typeof code !== 'string') return error instanceof Error ? error.name : 'unknown';
  return typeof syscall === 'string' ? `${code} ${syscall}` : code;
}

/** 改名盖住 to；目标被短暂占用时再试几次 */
export async function replaceByRename(from: string, to: string): Promise<void> {
  for (const wait of RENAME_RETRY_MS) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (process.platform !== 'win32' || !BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  await rename(from, to);
}

/** 恢复原样时也失败了：文件夹里可能新旧混着 */
export class RollbackError extends Error {
  constructor(readonly files: readonly string[], cause: unknown) {
    super('could not restore the previous files', { cause });
  }
}

/**
 * 一起替换 dir 里的几个文件（包内路径 → 内容）：要么全换成新的，要么保持原样。
 * 新内容和原文件的备份都先写好，再逐个改名；中途失败就把换过的改回去、把新加的删掉
 */
export async function replaceFiles(dir: string, files: Iterable<readonly [string, string | Uint8Array]>): Promise<void> {
  const temp = () => join(dir, `.${randomBytes(6).toString('hex')}.tmp`);
  const items: { rel: string; target: string; next: string; old: string | null }[] = [];
  const keep = new Set<string>();
  let done = 0;
  try {
    for (const [rel, data] of files) {
      const item = { rel, target: join(dir, ...rel.split('/')), next: temp(), old: temp() as string | null };
      items.push(item);
      await writeFile(item.next, data);
      await copyFile(item.target, item.old!).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        item.old = null;
      });
    }
    for (const item of items) {
      if (item.old === null) await mkdir(dirname(item.target), { recursive: true });
      await replaceByRename(item.next, item.target);
      done++;
    }
  } catch (error) {
    const stuck: string[] = [];
    for (const item of items.slice(0, done).reverse()) {
      try {
        if (item.old === null) await rm(item.target, { force: true, maxRetries: 5, retryDelay: 50 });
        else await replaceByRename(item.old, item.target);
      } catch {
        stuck.push(item.rel);
        // 备份留着，里面是原来的内容
        if (item.old !== null) keep.add(item.old);
      }
    }
    if (stuck.length > 0) throw new RollbackError(stuck, error);
    throw error;
  } finally {
    for (const { next, old } of items) {
      for (const file of [next, old]) if (file !== null && !keep.has(file)) await rm(file, { force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
    }
  }
}

/**
 * 用准备好的文件夹 next 换掉 target（可以还没有）。原来的先挪到 aside 再删，换不进去就挪回来。
 * next、target、aside 要在同一个盘上
 */
export async function replaceDir(next: string, target: string, aside: string): Promise<void> {
  if (!(await lstat(target).catch(() => null))) return replaceByRename(next, target);
  await replaceByRename(target, aside);
  try {
    await replaceByRename(next, target);
  } catch (error) {
    await replaceByRename(aside, target);
    throw error;
  }
  await rm(aside, { recursive: true, force: true }).catch(() => undefined);
}

/**
 * 读和挪动互相等：文件夹里有文件开着时 Windows 不让改名，读的人也会撞上文件夹不在的那一瞬间。
 * 挪动等正在读的读完，之后来读的等它挪完。read 里不能再套 read
 */
export class MoveGate {
  private readonly reading = new Set<Promise<unknown>>();
  private moving: Promise<void> | null = null;

  async read<T>(fn: () => Promise<T>): Promise<T> {
    while (this.moving) await this.moving;
    const run = fn();
    this.reading.add(run);
    try {
      return await run;
    } finally {
      this.reading.delete(run);
    }
  }

  async move<T>(fn: () => Promise<T>): Promise<T> {
    while (this.moving) await this.moving;
    let done!: () => void;
    this.moving = new Promise((resolve) => { done = resolve; });
    try {
      await Promise.allSettled(this.reading);
      return await fn();
    } finally {
      this.moving = null;
      done();
    }
  }
}
