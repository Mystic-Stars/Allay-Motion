// 封面的保存（docs/cover-maker.md 6）：渲染进程交来编码好的 PNG / JPEG 字节（已由 CoverSaveSchema 校验文件头和大小），
// 主进程弹保存对话框、原子写入（先写 .partial 再改名）。渲染进程拿不到路径，只拿到保存 ID，用来“在文件夹中显示”。
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { CoverFormat, CoverSaveRequest, CoverSaveResult } from '../../shared/cover';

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
  /** 在文件夹中显示 */
  showItem(path: string): void;
  log?(message: string): void;
}

const EXT: Record<CoverFormat, string> = { png: 'png', jpg: 'jpg' };
const KNOWN_EXT: Record<CoverFormat, RegExp> = { png: /^\.png$/i, jpg: /^\.jpe?g$/i };

export class CoverService {
  private readonly saved = new Map<string, string>();

  constructor(private readonly opts: CoverServiceOptions) {}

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
    const partial = `${target}.partial`;
    try {
      await writeFile(partial, req.bytes);
      await rename(partial, target);
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined);
      this.opts.log?.(`cover save failed: ${error instanceof Error ? error.message : String(error)}`);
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
