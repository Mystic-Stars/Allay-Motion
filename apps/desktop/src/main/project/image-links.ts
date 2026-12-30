// 本机图片是例外的外部依赖。工程可以记住路径，但不能凭自己写的路径要求读文件。
// 只有主进程发过授权的路径可取得本机凭据。跨机器、旧版本、文件失联时保留可另存的占位。
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, win32 } from 'node:path';
import { z } from 'zod';
import type { ProjectFile } from '../../shared/project';
import type { MediaImageState } from '../../shared/project-media';
import type { FileGrants } from '../file-grants';
import { readBounded } from '../resources/png-file';

type Proof = NonNullable<ProjectFile['imageProofs']>[string];
type Link = { path: string; stamp: Proof; authorized: boolean };
export const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const KeySchema = z.strictObject({ formatVersion: z.literal(1), key: z.string().regex(/^[0-9a-f]{64}$/) });

/**
 * Windows 的 realpath 会展开 8.3 短名。只认可本地盘上逐级指向同一对象的短名，
 * 不能直接比较两次 realpath 的结果，否则中间的目录联接或软链接也会被放行。
 */
async function sameImagePath(path: string, actual: string): Promise<boolean> {
  if (relative(path, actual) === '') return true;
  if (process.platform !== 'win32' || !path.includes('~')) return false;
  const given = win32.resolve(path).split('\\');
  const expanded = win32.resolve(actual).split('\\');
  if (given.length !== expanded.length || !/^[a-z]:$/i.test(given[0]!) || given[0]!.toLowerCase() !== expanded[0]!.toLowerCase()) return false;
  let shortened = false;
  for (let i = 1; i < given.length; i++) {
    const name = given[i]!;
    if (name.toLowerCase() !== expanded[i]!.toLowerCase()) {
      if (win32.parse(name).name.length > 8 || !/^[^.:~\s]{1,6}~\d+(?:\.[^.:\s]{1,3})?$/.test(name)) return false;
      shortened = true;
    }
    if (!shortened) continue;
    const [left, right] = await Promise.all([given, expanded].map((parts) =>
      lstat(parts.slice(0, i + 1).join('\\'), { bigint: true })));
    if (!left || !right || left.isSymbolicLink() || right.isSymbolicLink() ||
      left.ino === 0n || left.dev !== right.dev || left.ino !== right.ino) return false;
    if (i + 1 < given.length ? !left.isDirectory() : !left.isFile()) return false;
  }
  return shortened;
}

/** 对话框选中的是本机普通文件。目录或文件被改成软链接时原凭据不能跟到新位置。 */
export async function ordinaryImage(path: string): Promise<boolean> {
  if (!isAbsolute(path) || path.includes('\0')) return false;
  try {
    const s = await lstat(path);
    return s.isFile() && s.size > 0 && s.size <= MAX_IMAGE_BYTES && await sameImagePath(path, await realpath(path));
  } catch {
    return false;
  }
}

export class ProjectImageLinks {
  private readonly links = new Map<string, Link>();
  private key: Promise<Buffer | null> | undefined;

  constructor(private readonly userDataDir: string, private readonly grants: FileGrants) {}

  private async loadKey(): Promise<Buffer | null> {
    const path = join(this.userDataDir, 'project-images.json');
    try {
      await mkdir(this.userDataDir, { recursive: true });
      // 首次保存时可能同时在写恢复稿，已存在的密钥不覆盖。
      const key = randomBytes(32).toString('hex');
      await writeFile(path, JSON.stringify({ formatVersion: 1, key }), { flag: 'wx', mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'EEXIST') throw e;
      });
      const bytes = await readBounded(path, 1024);
      if (!bytes) return null;
      const raw: unknown = JSON.parse(bytes.toString('utf8'));
      return Buffer.from(KeySchema.parse(raw).key, 'hex');
    } catch {
      // 即便应用数据目录不可写也要能保留引用，下一次用户重新确认。
      return null;
    }
  }

  private async proof(path: string, hash?: string): Promise<string | undefined> {
    const key = await (this.key ??= this.loadKey());
    return key ? createHmac('sha256', key).update(JSON.stringify([path, hash ?? null])).digest('hex') : undefined;
  }

  private async digest(path: string): Promise<string | undefined> {
    const bytes = await readBounded(path, MAX_IMAGE_BYTES).catch(() => null);
    return bytes ? createHash('sha256').update(bytes).digest('hex') : undefined;
  }

  /** 从工程读入。一定先查授权，未知路径连 stat 都不能做（例如网络共享）。 */
  async restore(path: string, stamp: Proof | undefined): Promise<{ ref: string; offline: boolean; needsPermission: boolean }> {
    const expected = stamp?.proof && await this.proof(path, stamp.hash);
    const authorized = !!expected && !!stamp?.proof && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(stamp.proof, 'hex'));
    const offline = !authorized || !(await ordinaryImage(path));
    const ref = offline ? randomUUID() : this.grants.grant(path);
    this.links.set(ref, { path, stamp: stamp ?? {}, authorized });
    return { ref, offline, needsPermission: !authorized };
  }

  /** 未授权的路径只允许原样写回。不能借另存为、恢复文件或文件夹搜索给它补签。 */
  async persist(ref: string): Promise<Link | null> {
    const known = this.links.get(ref);
    if (known) return known;
    const path = this.grants.resolve(ref);
    if (!path) return null;
    const hash = await ordinaryImage(path) ? await this.digest(path) : undefined;
    const proof = await this.proof(path, hash);
    const link = { path, stamp: { hash, proof }, authorized: true };
    this.links.set(ref, link);
    return link;
  }

  isOffline(ref: string): boolean {
    return this.links.has(ref) && !this.grants.resolve(ref);
  }

  async inspect(ids: readonly string[]): Promise<MediaImageState[]> {
    const states: MediaImageState[] = [];
    for (const id of ids) {
      const ref = id.slice(5);
      const link = await this.persist(ref);
      const name = link ? win32.basename(basename(link.path)).slice(0, 255) : '';
      const hash = link?.stamp.hash;
      const live = link?.authorized && !this.isOffline(ref) && await ordinaryImage(link.path);
      const current = live && hash ? await this.digest(link.path) : undefined;
      const status = !live || (hash && !current) ? 'missing' : hash && hash !== current ? 'changed' : 'ok';
      states.push({ id, name, status, needsPermission: !link?.authorized, hash });
    }
    return states;
  }
}
