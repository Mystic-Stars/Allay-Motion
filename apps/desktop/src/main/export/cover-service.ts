// 封面的保存（docs/cover-maker.md 6）：渲染进程交来编码好的 PNG / JPEG 字节（已由 CoverSaveSchema 校验文件头和大小），
// 主进程弹保存对话框、原子写入（先写 .partial 再改名）。渲染进程拿不到路径，只拿到保存 ID，用来“在文件夹中显示”。
import { randomUUID } from 'node:crypto';
import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { errorCode, replaceByRename } from '../atomic-write';
import { CoverBatchSchema, CoverSaveSchema, type CoverBatch, type CoverBatchResult, type CoverFormat, type CoverSaveRequest, type CoverSaveResult } from '../../shared/cover';

export class UnknownCoverError extends Error {
  constructor() {
    super('unknown cover');
  }
}

export interface CoverServiceOptions {
  /** 测试开关：不弹对话框，直接写到这个目录（重名加序号） */
  testTarget: string | null;
  /** 对话框的缺省文件夹（导出文件夹）；没有时为 null */
  defaultFolder(): string | null;
  /** 主进程的保存对话框；取消时为 null */
  pickPath(defaultPath: string, format: CoverFormat): Promise<string | null>;
  /** 批量时只选一次目录，不向页面提供路径。 */
  pickFolder?(defaultFolder: string | null): Promise<string | null>;
  /** 在文件夹中显示 */
  showItem(path: string): void;
  log?(message: string): void;
}

const EXT: Record<CoverFormat, string> = { png: 'png', jpg: 'jpg' };
const KNOWN_EXT: Record<CoverFormat, RegExp> = { png: /^\.png$/i, jpg: /^\.jpe?g$/i };

export class CoverService {
  private readonly saved = new Map<string, string>();
  private batch: { id: string; folder: string; plan: CoverBatch; index: number; busy: boolean } | null = null;
  private choosing = false;

  constructor(private readonly opts: CoverServiceOptions) {}

  async beginBatch(plan: CoverBatch): Promise<CoverBatchResult> {
    const checked = CoverBatchSchema.parse(plan);
    if (this.choosing || this.batch?.busy) return { ok: false, error: 'write-failed' };
    this.choosing = true;
    this.batch = null;
    try {
      const folder = this.opts.testTarget ?? await this.opts.pickFolder?.(this.opts.defaultFolder());
      if (!folder) return { canceled: true };
      if (this.opts.testTarget) await mkdir(folder, { recursive: true });
      const id = randomUUID();
      this.batch = { id, folder, plan: checked, index: 0, busy: false };
      return { ok: true, id };
    } catch (error) {
      this.opts.log?.(`cover batch failed: ${errorCode(error)}`);
      return { ok: false, error: 'write-failed' };
    } finally {
      this.choosing = false;
    }
  }

  /** 每次只接收名单中的下一张，避免并发写入、追加任意文件或重复使用授权。 */
  async writeBatch(id: string, req: CoverSaveRequest): Promise<CoverSaveResult> {
    const batch = this.batch;
    const expected = batch?.plan[batch.index];
    if (!batch || id !== batch.id || batch.busy || !expected || req.format !== expected.format || req.suggestedName !== expected.suggestedName || !CoverSaveSchema.safeParse(req).success) throw new UnknownCoverError();
    batch.busy = true;
    try {
      const target = join(batch.folder, `${expected.suggestedName}.${EXT[expected.format]}`);
      const saved = await this.write(target, req.bytes, true);
      if ('id' in saved) batch.index++;
      return saved;
    } finally {
      batch.busy = false;
    }
  }

  finishBatch(id: string): boolean {
    if (this.batch?.id !== id || this.batch.busy) return false;
    this.batch = null;
    return true;
  }

  async save(req: CoverSaveRequest): Promise<CoverSaveResult> {
    const fileName = `${req.suggestedName}.${EXT[req.format]}`;
    let target: string | null;
    if (this.opts.testTarget) {
      // 与视频导出的测试目录一样，不存在就建
      await mkdir(this.opts.testTarget, { recursive: true });
      target = await uniqueFile(join(this.opts.testTarget, fileName));
    }
    else {
      const folder = this.opts.defaultFolder();
      target = await this.opts.pickPath(folder ? join(folder, fileName) : fileName, req.format);
    }
    if (!target) return { canceled: true };
    // 用户在对话框里删掉了扩展名时补上（对话框只给了这一种格式）
    if (!KNOWN_EXT[req.format].test(extname(target))) target = `${target}.${EXT[req.format]}`;
    return this.write(target, req.bytes, false);
  }

  private async write(target: string, bytes: Uint8Array, exclusive: boolean): Promise<CoverSaveResult> {
    const partial = join(dirname(target), `.${randomUUID()}.partial`);
    let reserved = false;
    try {
      await writeFile(partial, bytes, { flag: 'wx' });
      if (exclusive) {
        // 先以 wx 占位。即便在检查重名后有外部程序新建同名文件也绝不覆盖。
        target = await uniqueFile(target);
        const slot = await open(target, 'wx');
        reserved = true;
        await slot.close();
      }
      await replaceByRename(partial, target);
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined);
      if (reserved) await rm(target, { force: true }).catch(() => undefined);
      this.opts.log?.(`cover save failed: ${errorCode(error)}`);
      return { ok: false, error: 'write-failed' };
    }
    const id = randomUUID();
    this.saved.set(id, target);
    return { ok: true, id, fileName: basename(target) };
  }

  /** 只认这个进程里保存成功的封面 */
  reveal(id: string): void {
    const path = this.saved.get(id);
    if (!path) throw new UnknownCoverError();
    this.opts.showItem(path);
  }
}

/** 重名时加 “ (2)”、“ (3)”…… */
export async function uniqueFile(target: string): Promise<string> {
  const ext = extname(target);
  const stem = basename(target, ext);
  let final = target;
  for (let n = 2; (await exists(final)) || (await exists(`${final}.partial`)); n++) final = join(dirname(target), `${stem} (${n})${ext}`);
  return final;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
