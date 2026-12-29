import { spawn } from 'node:child_process';
import type { VideoFrame } from '../../shared/videos';
import { inputArgs, type VideoFile } from './video-probe';

const CACHE_BYTES = 128 * 1024 ** 2;
const MAX_SESSIONS = 2;
const MAX_FORWARD_SKIP = 8;

function frameSize(file: VideoFile, edge: number) {
  const scale = Math.min(1, edge / Math.max(file.video.width, file.video.height));
  const width = Math.max(1, Math.round(file.video.width * scale)), height = Math.max(1, Math.round(file.video.height * scale));
  return { width, height };
}

/** stdout 受管道背压控制；一次只装配一整帧，保留跨过帧边界的那段字节。 */
function startSession(ffmpeg: string, path: string, file: VideoFile, first: number, edge: number, signal?: AbortSignal) {
  const { width, height } = frameSize(file, edge);
  const format = file.premultiplied ? 'format=gbrap,unpremultiply=inplace=1,format=rgba' : 'format=rgba';
  const filter = `select=gte(n\\,${first}),scale=${width}:${height}:in_color_matrix=${file.matrix}:in_range=${file.range}:out_range=full,${format}`;
  const proc = spawn(ffmpeg, ['-nostdin', '-v', 'error', '-xerror', ...inputArgs(file.demuxer), '-noautorotate', '-reinit_filter', '0',
    ...(file.decoder ? ['-c:v', file.decoder] : []), '-i', path, '-map', '0:V:0', '-an', '-sn', '-dn',
    '-vf', filter, '-fps_mode', 'passthrough', '-c:v', 'rawvideo', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'],
  { windowsHide: true, signal, stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = new Promise<void>((resolve) => proc.once('close', () => resolve()));
  proc.on('error', () => proc.stdout.destroy());
  const chunks = proc.stdout[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  let rest: Buffer = Buffer.alloc(0);
  return {
    id: file.video.id, next: first,
    async read(): Promise<VideoFrame> {
      const rgba = new Uint8Array(width * height * 4);
      const timer = setTimeout(() => proc.kill(), 120_000);
      try {
        for (let offset = 0; offset < rgba.length;) {
          if (!rest.length) {
            const chunk = await chunks.next();
            if (chunk.done) throw new Error('video-decode-failed');
            rest = chunk.value;
          }
          const size = Math.min(rest.length, rgba.length - offset);
          rgba.set(rest.subarray(0, size), offset);
          offset += size;
          rest = rest.subarray(size);
        }
        this.next++;
        return { width, height, rgba };
      } finally {
        clearTimeout(timer);
      }
    },
    stop() { proc.stdout.destroy(); proc.kill(); return closed; },
  };
}

/** 调用方串行调度读帧和失效。Map 的插入顺序用于会话与帧的 LRU 淘汰。 */
export class VideoDecoder {
  private sessions = new Map<string, ReturnType<typeof startSession>>();
  private previous = new Map<string, number>();
  private cache = new Map<string, VideoFrame>();
  private bytes = 0;

  constructor(private readonly budget = CACHE_BYTES, private readonly signal?: AbortSignal) {}

  private async stop(key: string) {
    const session = this.sessions.get(key);
    this.sessions.delete(key);
    await session?.stop();
  }

  async forget(id?: string) {
    for (const key of this.previous.keys()) if (!id || key.startsWith(`${id}/`)) this.previous.delete(key);
    for (const [key, frame] of this.cache) {
      if (id && !key.startsWith(`${id}/`)) continue;
      this.bytes -= frame.rgba.byteLength;
      this.cache.delete(key);
    }
    await Promise.all([...this.sessions].filter(([, s]) => !id || s.id === id).map(([key]) => this.stop(key)));
  }

  /** 同一帧在解码窗口重叠时可能碰到多次。替换之前扣回旧值，所有来源共用原来的 LRU 预算。 */
  private remember(key: string, frame: VideoFrame) {
    this.bytes -= this.cache.get(key)?.rgba.byteLength ?? 0;
    this.cache.delete(key);
    this.cache.set(key, frame);
    this.bytes += frame.rgba.byteLength;
    while (this.bytes > this.budget && this.cache.size) {
      const [oldKey, old] = this.cache.entries().next().value!;
      this.bytes -= old.rgba.byteLength;
      this.cache.delete(oldKey);
    }
  }

  async read(ffmpeg: string, path: string, file: VideoFile, index: number, edge: number): Promise<VideoFrame> {
    if (index >= file.video.frameCount) throw new Error('video-frame-out-of-range');
    const key = `${file.video.id}/${edge}`, frameKey = `${key}/${index}`;
    const last = this.previous.get(key);
    this.previous.delete(key);
    this.previous.set(key, index);
    if (this.previous.size > MAX_SESSIONS) this.previous.delete(this.previous.keys().next().value!);
    const backwards = last !== undefined && index < last && last - index <= MAX_FORWARD_SKIP;
    const cached = this.cache.get(frameKey);
    if (cached) {
      this.cache.delete(frameKey);
      this.cache.set(frameKey, cached);
      return cached;
    }
    let session = this.sessions.get(key);
    if (!session || index < session.next || index - session.next > MAX_FORWARD_SKIP) {
      await this.stop(key);
      if (this.sessions.size >= MAX_SESSIONS) await this.stop(this.sessions.keys().next().value!);
      // 倒放时从前面几帧开始，仍然由同一条 select 按解码序号定位，避免每看一帧都重启。
      // 只用一份会话的预算，且预留不超过正放时允许跳过的帧数。
      let first = index;
      if (backwards) {
        const { width, height } = frameSize(file, edge);
        const capacity = Math.floor(this.budget / MAX_SESSIONS / (4 * width * height));
        first = Math.max(0, index - Math.max(0, Math.min(MAX_FORWARD_SKIP, capacity - 1)));
      }
      session = startSession(ffmpeg, path, file, first, edge, this.signal);
    }
    this.sessions.delete(key);
    this.sessions.set(key, session);
    try {
      while (session.next < index) {
        const skipped = session.next;
        const frame = await session.read();
        if (backwards) this.remember(`${key}/${skipped}`, frame);
      }
      const frame = await session.read();
      if (session.next === file.video.frameCount) await this.stop(key);
      this.remember(frameKey, frame);
      return frame;
    } catch (error) {
      await this.stop(key);
      throw error;
    }
  }
}
