// 本机续渲缓存。每帧是 FFmpeg 收到的同一份直通 RGBA，独立压缩、校验、原子改名。
// 只有核验过资源的连续前缀可以重放。任务未完成时没有成品文件也可以在下次运行中恢复。
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readdir, rmdir, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deflateRaw, inflateRaw } from 'node:zlib';
import { z } from 'zod';
import { replaceByRename } from '../atomic-write';
import { ExportStartSchema, MAX_EXPORT_FRAMES, sanitizeFileName, type ExportStartRequest } from '../../shared/export';
import { spaceBudget } from '../../shared/export-space';
import {
  RESUME_DAYS, RESUME_LIMIT, ResumeIdSchema, ResumeResourcesSchema, ResumeSettingsSchema,
  type ResumeEntry, type ResumeResource, type ResumeStatus, type ResumeUpdate, type ResumeWarning,
} from '../../shared/export-resume';

const compress = promisify(deflateRaw);
const decompress = promisify(inflateRaw);
const HASH_BYTES = 32;
const HEADER_BYTES = 4 + HASH_BYTES;
const MAX_METADATA = 4 * 1024 ** 2;
const DISK_RESERVE = 1024 ** 3;
const MAX_AGE = RESUME_DAYS * 86_400_000;
const MAX_ENTRIES = 12;
const FRAME_NAME = /^(\d{5})\.rgba$/;
const TEMP_NAME = /^\.[a-f0-9-]{36}\.tmp$/;
const FILE = 'manifest.json';
const Manifest = z.strictObject({
  id: ResumeIdSchema,
  epoch: z.uuid(),
  name: z.string().min(1).max(120),
  width: ExportStartSchema.shape.width,
  height: ExportStartSchema.shape.height,
  fps: ExportStartSchema.shape.fps,
  preset: ExportStartSchema.shape.preset,
  settings: ResumeSettingsSchema.optional(),
  total: z.int().min(1).max(MAX_EXPORT_FRAMES),
  resources: ResumeResourcesSchema,
});
type Metadata = z.infer<typeof Manifest>;
const Document = z.strictObject({ formatVersion: z.literal(1), metadata: Manifest, checksum: ResumeIdSchema });
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const frameName = (index: number) => String(index).padStart(5, '0') + '.rgba';
const keyOf = (item: ResumeResource) => item.kind + ':' + item.id;

interface Stored {
  meta: Metadata;
  frames: number;
  bytes: number;
  updated: number;
}

interface Session {
  jobId: string;
  meta: Metadata;
  available: number;
  verified: boolean;
  next: number;
  used: number;
  output: number;
  binding?: { count: number; hash: string };
  warning?: ResumeWarning;
}

// 帧头记录本帧渲染时已提交的资源数量。即使掉电后只找回旧清单，也不能用它跳过依赖新素材的帧。
function frameDigest(s: Session, index: number, count: number, data: Buffer): Buffer {
  if (count > s.meta.resources.length) throw new Error('resume manifest is incomplete');
  if (s.binding?.count !== count) s.binding = { count, hash: digest(JSON.stringify(s.meta.resources.slice(0, count))) };
  return createHash('sha256').update(s.meta.id).update(s.meta.epoch).update(s.binding.hash).update(frameName(index)).update(data).digest();
}

class InvalidCacheFile extends Error {}

async function directory(dir: string) {
  const s = await lstat(dir);
  if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('invalid resume directory');
  return s;
}

async function readBounded(path: string, max: number): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > max) throw new InvalidCacheFile('invalid resume file');
  const handle = await open(path, 'r');
  try {
    const s = await handle.stat();
    if (!s.isFile() || s.nlink !== 1 || s.dev !== info.dev || s.ino !== info.ino || s.size !== info.size) throw new Error('resume file changed');
    const buffer = Buffer.allocUnsafe(info.size);
    let at = 0;
    while (at < buffer.length) {
      const { bytesRead } = await handle.read(buffer, at, buffer.length - at, at);
      if (!bytesRead) throw new Error('short resume file');
      at += bytesRead;
    }
    return buffer;
  } finally {
    await handle.close();
  }
}

async function atomic(dir: string, name: string, bytes: Buffer, header?: Buffer): Promise<void> {
  const temp = join(dir, '.' + randomUUID() + '.tmp');
  try {
    // 分开写帧头和压缩数据，避免在主进程再分配一份大帧。
    await writeFile(temp, header ? [header, bytes] : bytes, { flag: 'wx', mode: 0o600, flush: name === FILE });
    await replaceByRename(temp, join(dir, name));
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

// 全部操作串行，避免并行的几帧抢预算或晚到的写入重新建出已删除的缓存。
// 清理只认缓存目录下的固定文件名，不递归进入未知目录和符号链接。
export class ResumeCache {
  private active: Session | null = null;
  private tail: Promise<void> = Promise.resolve();
  private blockBytes = 4096;

  constructor(
    private readonly root: string,
    private readonly version: string,
    private readonly limit = RESUME_LIMIT,
    private readonly reserve = DISK_RESERVE,
  ) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.tail.then(fn);
    this.tail = job.then(() => undefined, () => undefined);
    return job;
  }

  private sizeOnDisk(size: number): number {
    return Math.ceil(size / this.blockBytes) * this.blockBytes;
  }

  private async folder(id: string): Promise<string> {
    await directory(this.root);
    const dir = join(this.root, ResumeIdSchema.parse(id));
    await directory(dir);
    return dir;
  }

  private async remove(id: string): Promise<void> {
    const dir = await this.folder(id);
    const files = await readdir(dir, { withFileTypes: true });
    for (let i = 0; i < files.length; i += 32) {
      await Promise.all(files.slice(i, i + 32).map(async (entry) => {
        if (entry.isFile() && (entry.name === FILE || FRAME_NAME.test(entry.name) || TEMP_NAME.test(entry.name))) await unlink(join(dir, entry.name));
      }));
    }
    await rmdir(dir);
  }

  private async inspect(id: string): Promise<Stored | null> {
    const dir = await this.folder(id);
    let raw: Buffer;
    let input: unknown;
    try {
      raw = await readBounded(join(dir, FILE), MAX_METADATA);
      input = JSON.parse(raw.toString('utf8')) as unknown;
    } catch (error) {
      // 短暂被占用或权限变化不能当作清单损坏，否则检查本身会丢掉可恢复的帧。
      if (error instanceof InvalidCacheFile || error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const parsed = Document.safeParse(input);
    if (!parsed.success) return null;
    const { metadata: meta, checksum } = parsed.data;
    if (meta.id !== id || digest(JSON.stringify(meta)) !== checksum) return null;
    const files = await readdir(dir, { withFileTypes: true });
    let bytes = this.sizeOnDisk(raw.length);
    let updated = 0;
    const indexes = new Set<number>();
    for (let i = 0; i < files.length; i += 32) {
      await Promise.all(files.slice(i, i + 32).map(async (entry) => {
        if (!entry.isFile()) return;
        const name = entry.name;
        if (TEMP_NAME.test(name)) return unlink(join(dir, name));
        const match = FRAME_NAME.exec(name);
        if (!match) return;
        const s = await lstat(join(dir, name));
        bytes += this.sizeOnDisk(s.size);
        updated = Math.max(updated, s.mtimeMs);
        if (s.isFile() && s.nlink === 1 && s.size > HEADER_BYTES && Number(match[1]) < meta.total) indexes.add(Number(match[1]));
      }));
    }
    let frames = 0;
    while (indexes.has(frames)) frames++;
    return { meta, frames, bytes, updated };
  }

  private async scan(): Promise<Stored[]> {
    try {
      await directory(this.root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    // 许多压缩后的空帧只有几十字节。大分配单元的卷要按磁盘占用而非数据长度核算。
    const block = await statfs(this.root).then((s) => Number(s.bsize), () => 4096);
    this.blockBytes = Math.max(4096, block);
    const entries: Stored[] = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ResumeIdSchema.safeParse(entry.name).success) continue;
      const found = await this.inspect(entry.name);
      if (this.active?.meta.id !== entry.name && (!found?.frames || Date.now() - found.updated > MAX_AGE)) {
        await this.remove(entry.name);
      } else if (found) entries.push(found);
    }
    return entries.sort((a, b) => b.updated - a.updated);
  }

  list(): Promise<ResumeEntry[]> {
    return this.run(async () => (await this.scan()).map(({ meta, frames, bytes, updated }) => ({
      id: meta.id, name: meta.name, width: meta.width, height: meta.height, fps: meta.fps, preset: meta.preset, settings: meta.settings,
      total: meta.total, frames, bytes, updated, active: meta.id === this.active?.meta.id,
    })));
  }

  discard(id: string): Promise<boolean> {
    return this.run(async () => {
      if (this.active?.meta.id === id || !ResumeIdSchema.safeParse(id).success) return false;
      await this.remove(id);
      return true;
    }).catch(() => false);
  }

  begin(jobId: string, req: ExportStartRequest, output: string): Promise<ResumeStatus> {
    return this.run<ResumeStatus>(async () => {
      if (this.active) return { available: 0, reason: 'busy' };
      const { width, height, fps, totalFrames: total, preset, cutFrame } = req;
      const id = digest(JSON.stringify([1, this.version, ResumeIdSchema.parse(req.resume), width, height, fps, total, preset, cutFrame]));
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const stored = await this.scan();
      const existing = stored.find((s) => s.meta.id === id);
      let used = stored.reduce((sum, entry) => sum + entry.bytes, 0);
      let count = stored.length;
      for (const old of stored.reverse()) {
        if (count < MAX_ENTRIES && used < this.limit * 0.9) break;
        if (old.meta.id === id) continue;
        await this.remove(old.meta.id);
        used -= old.bytes;
        count--;
      }
      const meta = existing?.meta ?? Manifest.parse({
        id, epoch: randomUUID(), name: sanitizeFileName(req.suggestedName), width, height, fps, preset, total, resources: [],
      });
      const sameDevice = (await directory(this.root)).dev === (await stat(output)).dev;
      this.active = {
        jobId, meta, available: existing?.frames ?? 0, verified: false, next: 0, used,
        output: sameDevice ? spaceBudget(req).estimate : 0,
      };
      return { available: this.active.available, resources: meta.resources };
    }).catch(() => ({ available: 0, reason: 'unavailable' as const }));
  }

  private async fits(session: Session, size: number): Promise<boolean> {
    if (session.used + size > this.limit) return false;
    const fs = await statfs(this.root, { bigint: true });
    return Number(fs.bavail * fs.bsize) >= this.reserve + session.output + size;
  }

  private stop(session: Session, reason: ResumeWarning): ResumeStatus {
    session.warning = reason;
    return { available: 0, reason };
  }

  update(jobId: string, update: ResumeUpdate, videoStamp?: (id: string) => Promise<string | null>): Promise<ResumeStatus> {
    return this.run<ResumeStatus>(async () => {
      const s = this.active;
      if (!s || s.jobId !== jobId) return { available: 0, reason: 'unavailable' };
      if (s.warning) return { available: 0, reason: s.warning };
      try {
        if (update.mode === 'disable') return this.stop(s, 'unavailable');
        if (update.mode === 'verify' ? s.verified : !s.verified) return this.stop(s, 'unavailable');
        const items = update.mode === 'verify' ? new Map<string, ResumeResource>() : new Map(s.meta.resources.map((r) => [keyOf(r), r]));
        for (const incoming of update.items) {
          let item = incoming;
          // 视频逐帧解码，不进入纹理路径。以实际库文件和解码配置补全来自渲染进程的元信息。
          if (item.kind === 'video') {
            const stamp = await videoStamp?.(item.id);
            if (!stamp) return this.stop(s, 'unavailable');
            item = { ...item, digest: digest(item.digest + stamp) };
          }
          const old = items.get(keyOf(item));
          if (old && old.digest !== item.digest) return this.stop(s, 'unavailable');
          items.set(keyOf(item), item);
        }
        // 上次中途才取到的模型和结构也要逐一核对。内容改变时先丢掉全部旧帧，不能接在新清单后面。
        if (s.meta.resources.some((old) => items.get(keyOf(old))?.digest !== old.digest)) {
          await this.remove(s.meta.id);
          s.used = (await this.scan()).reduce((sum, entry) => sum + entry.bytes, 0);
          s.meta.epoch = randomUUID();
          s.available = 0;
        }
        // 并行加载时每次完成顺序可能不同，已经落盘的依赖保持原顺序，后续新素材只追加。
        const resources = s.available ? [...s.meta.resources] : [];
        for (const item of resources) items.delete(keyOf(item));
        const settings = update.mode === 'verify' ? update.settings : s.meta.settings;
        const meta = Manifest.parse({ ...s.meta, settings, resources: [...resources, ...items.values()] });
        if (s.available && JSON.stringify(meta) === JSON.stringify(s.meta)) {
          s.verified = true;
          return { available: s.available };
        }
        const bytes = Buffer.from(JSON.stringify({ formatVersion: 1, metadata: meta, checksum: digest(JSON.stringify(meta)) }));
        if (bytes.length > MAX_METADATA) return this.stop(s, 'unavailable');
        if (!(await this.fits(s, this.sizeOnDisk(bytes.length)))) return this.stop(s, 'disk');
        await directory(this.root);
        const path = join(this.root, meta.id);
        await mkdir(path, { recursive: true, mode: 0o700 });
        const dir = await this.folder(meta.id);
        const previous = await lstat(join(dir, FILE)).then((f) => this.sizeOnDisk(f.size), () => 0);
        await atomic(dir, FILE, bytes);
        s.used += this.sizeOnDisk(bytes.length) - previous;
        s.meta = meta;
        s.verified = true;
        return { available: s.available };
      } catch {
        return this.stop(s, 'unavailable');
      }
    });
  }

  private async frame(s: Session, index: number): Promise<Uint8Array> {
    const length = s.meta.width * s.meta.height * 4;
    const dir = await this.folder(s.meta.id);
    // 压缩数据可能比原始像素略长。先核大小和摘要，再按精确的帧字节数限制解压。
    const file = await readBounded(join(dir, frameName(index)), length + 1024 ** 2);
    const packed = file.subarray(HEADER_BYTES);
    if (!file.subarray(4, HEADER_BYTES).equals(frameDigest(s, index, file.readUInt32LE(0), packed))) throw new Error('resume checksum mismatch');
    const data = await decompress(packed, { maxOutputLength: length });
    if (data.byteLength !== length) throw new Error('resume size mismatch');
    return data;
  }

  /** 只供同一次导出的编码器恢复。检查全部帧已到齐，再按原核验流程读取，不改变续渲进度。 */
  readCompleted(jobId: string, index: number): Promise<Uint8Array | null> {
    return this.run(async () => {
      const s = this.active;
      if (!s || s.jobId !== jobId || !s.verified || s.warning || s.next !== s.meta.total ||
        !Number.isInteger(index) || index < 0 || index >= s.next) return null;
      return this.frame(s, index).catch(() => null);
    });
  }

  read(jobId: string, index: number): Promise<Uint8Array | null> {
    return this.run(async () => {
      const s = this.active;
      if (!s || s.jobId !== jobId || !s.verified || s.warning || s.next !== index || index >= s.available) return null;
      try {
        const data = await this.frame(s, index);
        s.next++;
        return data;
      } catch {
        // 任一帧缺失、损坏或不可读，从它开始照常绘制。
        s.available = index;
        return null;
      }
    });
  }

  write(jobId: string, pixels: Uint8Array): Promise<ResumeWarning | undefined> {
    return this.run<ResumeWarning | undefined>(async () => {
      const s = this.active;
      if (!s || s.jobId !== jobId) return undefined;
      if (s.warning) return s.warning;
      if (!s.verified || s.next >= s.meta.total || pixels.byteLength !== s.meta.width * s.meta.height * 4) return this.stop(s, 'unavailable').reason;
      try {
        const dir = await this.folder(s.meta.id);
        const data = await compress(pixels, { level: 1 });
        const bytes = this.sizeOnDisk(HEADER_BYTES + data.byteLength);
        if (!(await this.fits(s, bytes))) return this.stop(s, 'disk').reason;
        const header = Buffer.allocUnsafe(HEADER_BYTES);
        header.writeUInt32LE(s.meta.resources.length);
        frameDigest(s, s.next, s.meta.resources.length, data).copy(header, 4);
        await atomic(dir, frameName(s.next), data, header);
        s.next++;
        s.used += bytes;
        return undefined;
      } catch (error) {
        return this.stop(s, (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'disk' : 'unavailable').reason;
      }
    });
  }

  end(jobId: string, success: boolean): Promise<void> {
    return this.run(async () => {
      const s = this.active;
      if (!s || s.jobId !== jobId) return;
      this.active = null;
      if (success || (!s.available && !s.next)) await this.remove(s.meta.id).catch(() => undefined);
    });
  }
}
