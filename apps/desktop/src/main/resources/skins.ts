import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { SkinIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { MAX_SKIN_BYTES, MAX_SKINS, SkinNameSchema, UserSkinInfoSchema, type ImportSkinResult, type UserSkinInfo } from '../../shared/skins';
import { MoveGate, replaceByRename, replaceDir } from '../atomic-write';
import { writeJsonAtomic } from '../settings-store';
import { inspectPng, readBounded } from './png-file';

const SkinFileSchema = z.strictObject({ formatVersion: z.literal(1), skin: UserSkinInfoSchema });

async function inspectSkin(bytes: Buffer): Promise<Pick<UserSkinInfo, 'width' | 'height'> | 'not-png' | 'invalid-png' | 'bad-dimensions'> {
  const size = await inspectPng(bytes, (width, height) => width === 64 && (height === 32 || height === 64));
  return typeof size === 'string' ? size : { width: 64, height: size.height === 32 ? 32 : 64 };
}

export class UserSkinStore {
  private readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private expendable: readonly string[] = [];

  constructor(userData: string, private readonly changed: (ids: [string]) => void = () => undefined) {
    this.dir = join(userData, 'skins');
  }

  private readonly gate = new MoveGate();

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async info(id: string): Promise<UserSkinInfo | null> {
    if (!SkinIdSchema.safeParse(id).success) return null;
    try {
      const dir = join(this.dir, id);
      if (!(await lstat(dir)).isDirectory() || !(await lstat(join(dir, 'meta.json'))).isFile()) return null;
      const raw = await readBounded(join(dir, 'meta.json'), 4096);
      const meta = raw && SkinFileSchema.parse(JSON.parse(raw.toString('utf8'))).skin;
      const png = await lstat(join(dir, 'skin.png'));
      return meta?.id === id && png.isFile() && png.size > 0 && png.size <= MAX_SKIN_BYTES ? meta : null;
    } catch {
      return null;
    }
  }

  list(): Promise<UserSkinInfo[]> {
    return this.gate.read(() => this.entries());
  }

  private async entries(): Promise<UserSkinInfo[]> {
    const entries = await readdir(this.dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const skins: UserSkinInfo[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const info = await this.info(entry.name);
      if (info) skins.push(info);
      if (skins.length === MAX_SKINS) break;
    }
    return skins.sort((a, b) => b.importedAt.localeCompare(a.importedAt) || a.id.localeCompare(b.id));
  }

  read(id: string): Promise<Uint8Array | null> {
    return this.gate.read(() => this.open(id));
  }

  private async open(id: string): Promise<Uint8Array | null> {
    if (!(await this.info(id))) return null;
    const bytes = await readBounded(join(this.dir, id, 'skin.png'), MAX_SKIN_BYTES).catch(() => null);
    return bytes && createHash('sha256').update(bytes).digest('hex') === id ? new Uint8Array(bytes) : null;
  }

  importFile(src: string): Promise<ImportSkinResult> {
    return this.serial(async (): Promise<ImportSkinResult> => {
      let bytes: Buffer | null;
      try {
        bytes = await readBounded(src, MAX_SKIN_BYTES);
      } catch {
        return { ok: false, error: 'unreadable' };
      }
      if (!bytes) return { ok: false, error: 'too-large' };
      return this.store(bytes, basename(src));
    });
  }

  /** 应用里画好的皮肤：和导入同一套检查 */
  save(name: string, png: Uint8Array): Promise<ImportSkinResult> {
    return this.serial(async () => (png.byteLength > MAX_SKIN_BYTES ? { ok: false, error: 'too-large' } : this.store(Buffer.from(png), name)));
  }

  private async store(bytes: Buffer, name: string): Promise<ImportSkinResult> {
    const size = await inspectSkin(bytes);
    if (typeof size === 'string') return { ok: false, error: size };
    const id = createHash('sha256').update(bytes).digest('hex');
    const existing = await this.info(id);
    if (existing && (await this.open(id))) return { ok: true, skin: existing };
    const skin = existing ?? UserSkinInfoSchema.parse({ id, name: name.trim().slice(0, 200).trim() || id, ...size, importedAt: new Date().toISOString() });
    let tmp: string | undefined;
    try {
      if (!existing && (await this.entries()).length >= MAX_SKINS) return { ok: false, error: 'library-full' };
      await mkdir(this.dir, { recursive: true });
      tmp = await mkdtemp(join(this.dir, '.import-'));
      await writeFile(join(tmp, 'skin.png'), bytes);
      await writeFile(join(tmp, 'meta.json'), JSON.stringify({ formatVersion: 1, skin }));
      const target = join(this.dir, id);
      // 原条目若被外部删掉一半或改坏，先移出库，再用完整副本恢复同一个哈希。
      const next = tmp;
      await this.gate.move(() => replaceDir(next, target, join(this.dir, `.remove-${randomUUID()}`)));
    } catch {
      return { ok: false, error: 'write-failed' };
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
    this.changed([id]);
    return { ok: true, skin };
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (!SkinIdSchema.safeParse(id).success) return false;
      const target = join(this.dir, id);
      if (!(await lstat(target).catch(() => null))) return false;
      const trash = join(this.dir, `.remove-${randomUUID()}`);
      // 挪不动就抛出去，皮肤还是原样
      await this.gate.move(() => replaceByRename(target, trash));
      // 改名即完成对外删除；临时目录即使被系统暂时占用也不可列、不可读。
      await rm(trash, { recursive: true, force: true }).catch(() => undefined);
      this.changed([id]);
      return true;
    });
  }

  /** 只有撤销记录还用得到的：退出时再删。每次给的是全部，换掉上一次的；异常退出时不删 */
  removeOnQuit(ids: readonly string[]): void {
    this.expendable = [...ids];
  }

  async close(): Promise<void> {
    for (const id of this.expendable) await this.remove(id).catch(() => false);
  }

  rename(id: string, name: string): Promise<UserSkinInfo | null> {
    return this.serial(async () => {
      const info = await this.info(id);
      if (!info) return null;
      const updated = { ...info, name: SkinNameSchema.parse(name) };
      if (updated.name !== info.name) {
        await this.gate.move(() => writeJsonAtomic(join(this.dir, id, 'meta.json'), { formatVersion: 1, skin: updated }));
        this.changed([id]);
      }
      return updated;
    });
  }
}
