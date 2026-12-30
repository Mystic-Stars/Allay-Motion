import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { VideoIdSchema } from '@allay/template-sdk';
import { MAX_VIDEO_BYTES, VideoNameSchema, type ImportVideoResult, type UserVideoInfo } from '../../shared/videos';
import { exeName } from '../export/ffmpeg-locate';
import { MoveGate, replaceByRename } from '../atomic-write';
import { writeJsonAtomic } from '../settings-store';
import { VideoDecoder } from './video-decoder';
import { probeVideo, VideoFileSchema, type VideoFile } from './video-probe';

export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'mkv'];
const SOURCE = 'source';
const MAX_FRAME_REQUESTS = 16;
class TooLarge extends Error {}

export class UserVideoStore {
  private readonly dir: string;
  private writes: Promise<unknown> = Promise.resolve();
  private reads: Promise<unknown> = Promise.resolve();
  private pending = 0;
  /** 列表和查有没有不排队，靠它和挪动错开 */
  private readonly gate = new MoveGate();
  private readonly abort = new AbortController();
  private readonly decoder = new VideoDecoder(undefined, this.abort.signal);

  constructor(userData: string, private readonly ffmpegPath: () => string | null = () => null,
    private readonly changed: (ids: [string]) => void = () => undefined) {
    this.dir = join(userData, 'videos');
  }

  private serial<T>(queue: 'writes' | 'reads', fn: () => Promise<T>): Promise<T> {
    const run = this[queue].then(() => { this.abort.signal.throwIfAborted(); return fn(); });
    this[queue] = run.catch(() => undefined);
    return run;
  }

  private async entry(id: string): Promise<VideoFile | null> {
    if (!VideoIdSchema.safeParse(id).success) return null;
    const dir = join(this.dir, id);
    try {
      if (!(await lstat(dir)).isDirectory()) return null;
      const meta = join(dir, 'meta.json');
      const info = await lstat(meta);
      if (!info.isFile() || info.size > 4096) return null;
      const file = VideoFileSchema.parse(JSON.parse(await readFile(meta, 'utf8')));
      const media = await lstat(join(dir, SOURCE));
      return file.video.id === id && media.isFile() && media.size === file.bytes && media.size <= MAX_VIDEO_BYTES ? file : null;
    } catch { return null; }
  }

  async has(id: string) { return Boolean(await this.gate.read(() => this.entry(id))); }

  /** 视频 ID 是导入内容的摘要。续渲时另核对库文件是否被原地替换，并让解码器丢掉旧预览帧。 */
  resumeStamp(id: string): Promise<string | null> {
    return this.serial('reads', async () => {
      const file = await this.entry(id);
      if (!file) return null;
      await this.decoder.forget(id);
      const s = await lstat(join(this.dir, id, SOURCE), { bigint: true });
      if (!s.isFile() || s.size !== BigInt(file.bytes)) return null;
      return createHash('sha256').update(JSON.stringify([
        id, file.demuxer, file.decoder, file.premultiplied, file.matrix, file.range,
        ...[s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].map(String),
      ])).digest('hex');
    });
  }

  /** 仅供主进程按清单流式打包，文件名和容器类型来自已校验的库记录。 */
  archiveSource(id: string) {
    return this.gate.read(async () => {
      const entry = await this.entry(id);
      return entry && { path: join(this.dir, id, SOURCE), name: entry.video.name, format: entry.demuxer === 'mov' ? 'mov' : 'mkv' };
    });
  }

  list(): Promise<UserVideoInfo[]> {
    return this.gate.read(() => this.entries());
  }

  private async entries(): Promise<UserVideoInfo[]> {
    const dirs = await readdir(this.dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const result: UserVideoInfo[] = [];
    for (const dir of dirs) {
      if (!dir.isDirectory()) continue;
      const file = await this.entry(dir.name);
      if (file) result.push(file.video);
    }
    return result.sort((a, b) => b.importedAt.localeCompare(a.importedAt) || a.id.localeCompare(b.id));
  }

  importFile(src: string, displayName?: string): Promise<ImportVideoResult> {
    return this.serial('writes', async (): Promise<ImportVideoResult> => {
      const ext = extname(src).slice(1).toLowerCase();
      if (!VIDEO_EXTENSIONS.includes(ext)) return { ok: false, error: 'unsupported-format' };
      const source = await stat(src).catch(() => null);
      if (!source?.isFile()) return { ok: false, error: 'unreadable' };
      if (source.size > MAX_VIDEO_BYTES) return { ok: false, error: 'too-large' };
      const ffmpeg = this.ffmpegPath();
      const ffprobe = ffmpeg && join(dirname(ffmpeg), exeName('ffprobe'));
      if (!ffprobe || !(await stat(ffprobe).catch(() => null))?.isFile()) return { ok: false, error: 'tools-missing' };
      let tmp: string | undefined;
      try {
        await mkdir(this.dir, { recursive: true });
        tmp = await mkdtemp(join(this.dir, '.import-'));
        const path = join(tmp, SOURCE);
        const hash = createHash('sha256');
        let bytes = 0;
        let readError = false;
        const input = createReadStream(src);
        input.on('error', () => { readError = true; });
        try {
          await pipeline(input, async function* (chunks: AsyncIterable<Buffer>) {
            for await (const chunk of chunks) {
              bytes += chunk.length;
              if (bytes > MAX_VIDEO_BYTES) throw new TooLarge();
              hash.update(chunk);
              yield chunk;
            }
          }, createWriteStream(path, { flags: 'wx' }), { signal: this.abort.signal });
        } catch (error) {
          return { ok: false, error: error instanceof TooLarge ? 'too-large' : readError ? 'unreadable' : 'write-failed' };
        }
        const id = hash.digest('hex');
        const existing = await this.entry(id);
        if (existing) return { ok: true, video: existing.video };
        let file: VideoFile;
        try {
          const { metadata, ...decode } = await probeVideo(ffprobe, path, ['mov', 'mp4'].includes(ext) ? 'mov' : 'matroska', this.abort.signal);
          file = VideoFileSchema.parse({ formatVersion: 1, bytes, ...decode,
            video: { id, name: (displayName ?? basename(src)).trim().slice(0, 200).trim() || id, importedAt: new Date().toISOString(), ...metadata } });
        } catch { return { ok: false, error: 'invalid-video' }; }
        await writeFile(join(tmp, 'meta.json'), JSON.stringify(file));
        const target = join(this.dir, id);
        if (await lstat(target).catch(() => null)) await this.discard(id);
        await replaceByRename(tmp, target);
        this.changed([id]);
        return { ok: true, video: file.video };
      } catch { return { ok: false, error: 'write-failed' }; }
      finally { if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined); }
    });
  }

  frame(id: string, index: number, edge: number) {
    if (this.pending >= MAX_FRAME_REQUESTS) return Promise.reject(new Error('video-busy'));
    this.pending++;
    return this.serial('reads', async () => {
      const file = await this.entry(id);
      const ffmpeg = this.ffmpegPath();
      if (!file || !ffmpeg) throw new Error('video-unavailable');
      return this.decoder.read(ffmpeg, join(this.dir, id, SOURCE), file, index, edge);
    }).finally(() => { this.pending--; });
  }

  rename(id: string, name: string) {
    return this.serial('writes', async () => {
      const file = await this.entry(id);
      if (!file) return null;
      const normalized = VideoNameSchema.parse(name);
      if (file.video.name !== normalized) {
        file.video.name = normalized;
        await this.gate.move(() => writeJsonAtomic(join(this.dir, id, 'meta.json'), file));
        this.changed([id]);
      }
      return file.video;
    });
  }

  private async discard(id: string) {
    const trash = join(this.dir, `.remove-${randomUUID()}`);
    await this.serial('reads', async () => {
      await this.decoder.forget(id);
      await this.gate.move(() => replaceByRename(join(this.dir, id), trash));
    });
    await rm(trash, { recursive: true, force: true }).catch(() => undefined);
  }

  remove(id: string) {
    return this.serial('writes', async () => {
      if (!VideoIdSchema.safeParse(id).success || !(await lstat(join(this.dir, id)).catch(() => null))) return false;
      await this.discard(id);
      this.changed([id]);
      return true;
    });
  }

  async close() {
    this.abort.abort();
    await Promise.all([this.reads, this.writes]);
    await this.decoder.forget();
  }
}
