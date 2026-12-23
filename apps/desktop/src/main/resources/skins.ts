import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import { decodePng, readPngHeader } from '@allay/assets';
import { SkinIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { MAX_SKIN_BYTES, MAX_SKINS, SkinNameSchema, UserSkinInfoSchema, type ImportSkinResult, type UserSkinInfo } from '../../shared/skins';
import { writeJsonAtomic } from '../settings-store';

const SkinFileSchema = z.strictObject({ formatVersion: z.literal(1), skin: UserSkinInfoSchema });

/** 限制实际读取量，包括打开后源文件变大的情况。 */
export async function readBounded(path: string, limit: number): Promise<Buffer | null> {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error('不是普通文件');
    if (stat.size > limit) return null;
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > stat.size) {
      if (offset > limit) return null;
      throw new Error('读取期间文件变大');
    }
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}

/** 通用像素解码器忽略 CRC 和 IEND；入库前也检查块的完整性和 IHDR 声明。 */
async function inspectSkin(bytes: Buffer): Promise<Pick<UserSkinInfo, 'width' | 'height'> | 'not-png' | 'invalid-png' | 'bad-dimensions'> {
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'not-png';
  const h = readPngHeader(bytes);
  if (!h) return 'invalid-png';
  if (h.width !== 64 || (h.height !== 32 && h.height !== 64)) return 'bad-dimensions';
  const depths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[h.colorType]?.includes(h.bitDepth) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28]! > 1) return 'invalid-png';
  let ended = false;
  for (let pos = 8; pos < bytes.length;) {
    if (bytes.length - pos < 12) return 'invalid-png';
    const size = bytes.readUInt32BE(pos);
    const end = pos + 8 + size;
    if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end)) return 'invalid-png';
    const type = bytes.toString('latin1', pos + 4, pos + 8);
    if (type === 'IHDR' && pos !== 8) return 'invalid-png';
    if (type === 'IEND') {
      ended = size === 0 && end + 4 === bytes.length;
      break;
    }
    pos = end + 4;
  }
  if (!ended) return 'invalid-png';
  try {
    // 最大的合法输入是 64² 个 RGBA16 像素，加上 Adam7 各扫描行的过滤字节。
    await decodePng(bytes, async (data) => inflateSync(data, { maxOutputLength: 64 * 64 * 8 + 128 }));
    return { width: h.width, height: h.height };
  } catch {
    return 'invalid-png';
  }
}

export class UserSkinStore {
  private readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(userData: string, private readonly changed: (ids: [string]) => void = () => undefined) {
    this.dir = join(userData, 'skins');
  }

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

  async list(): Promise<UserSkinInfo[]> {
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

  async read(id: string): Promise<Uint8Array | null> {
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
    if (existing && (await this.read(id))) return { ok: true, skin: existing };
    const skin = existing ?? UserSkinInfoSchema.parse({ id, name: name.trim().slice(0, 200).trim() || id, ...size, importedAt: new Date().toISOString() });
    let tmp: string | undefined;
    try {
      if (!existing && (await this.list()).length >= MAX_SKINS) return { ok: false, error: 'library-full' };
      await mkdir(this.dir, { recursive: true });
      tmp = await mkdtemp(join(this.dir, '.import-'));
      await writeFile(join(tmp, 'skin.png'), bytes);
      await writeFile(join(tmp, 'meta.json'), JSON.stringify({ formatVersion: 1, skin }));
      const target = join(this.dir, id);
      // 原条目若被外部删掉一半或改坏，先移出库，再用完整副本恢复同一个哈希。
      if (await lstat(target).catch(() => null)) await this.discard(target);
      await rename(tmp, target);
    } catch {
      return { ok: false, error: 'write-failed' };
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
    this.changed([id]);
    return { ok: true, skin };
  }

  private async discard(target: string): Promise<void> {
    const trash = join(this.dir, `.remove-${randomUUID()}`);
    await rename(target, trash);
    // 改名即完成对外删除；临时目录即使被系统暂时占用也不可列、不可读。
    await rm(trash, { recursive: true, force: true }).catch(() => undefined);
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (!SkinIdSchema.safeParse(id).success) return false;
      const target = join(this.dir, id);
      if (!(await lstat(target).catch(() => null))) return false;
      await this.discard(target);
      this.changed([id]);
      return true;
    });
  }

  rename(id: string, name: string): Promise<UserSkinInfo | null> {
    return this.serial(async () => {
      const info = await this.info(id);
      if (!info) return null;
      const updated = { ...info, name: SkinNameSchema.parse(name) };
      if (updated.name !== info.name) {
        await writeJsonAtomic(join(this.dir, id, 'meta.json'), { formatVersion: 1, skin: updated });
        this.changed([id]);
      }
      return updated;
    });
  }
}
