// 主线程一侧的 PNG 解码入口（T-PERF-1）：把解码交给 png-decode.worker.ts，像素用 transfer 交回。
// 整个窗口共用一个 Worker，第一次用到时才建；Worker 出错就让在等的请求都失败，下次再建一个新的。
// 没有 Worker 的环境（单元测试的 Node）在当前线程上跑同一份 decodePng。
import { PngDecodeError, type DecodedImage } from '@allay/assets';
import { decodePngHere, PngDecodeResponseSchema } from './png-decode-protocol';

/** 能收发消息的最小 Worker 接口（单元测试注入假的） */
export interface PngDecodeWorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<unknown>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror?: ((e: MessageEvent<unknown>) => void) | null;
}

function defaultWorker(): PngDecodeWorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./png-decode.worker.ts', import.meta.url), { type: 'module', name: 'png-decode' });
}

interface Pending {
  resolve(img: DecodedImage): void;
  reject(error: Error): void;
}

export class PngDecoder {
  private worker: PngDecodeWorkerLike | null = null;
  private readonly pending = new Map<number, Pending>();
  private seq = 0;

  constructor(private readonly create: () => PngDecodeWorkerLike | null = defaultWorker) {}

  decode(png: Uint8Array): Promise<DecodedImage> {
    const worker = this.ensure();
    if (!worker) return decodePngHere(png);
    const id = ++this.seq;
    return new Promise<DecodedImage>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      // 输入不转移：调用方可能还要用这份字节（PNG 文件本身不大，复制很便宜）
      worker.postMessage({ id, png });
    });
  }

  /** 测试用：在等的请求数 */
  get inFlight(): number {
    return this.pending.size;
  }

  dispose(): void {
    this.fail(new Error('png decoder disposed'));
  }

  private ensure(): PngDecodeWorkerLike | null {
    if (this.worker) return this.worker;
    const w = this.create();
    if (!w) return null;
    w.onmessage = (e) => this.receive(e.data);
    w.onerror = (e) => {
      e.preventDefault?.();
      this.fail(new Error(`png decode worker error: ${e.message || 'unknown'}`));
    };
    w.onmessageerror = () => this.fail(new Error('png decode worker sent an unreadable message'));
    this.worker = w;
    return w;
  }

  private receive(raw: unknown): void {
    const parsed = PngDecodeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      this.fail(new Error('png decode worker sent an invalid message'));
      return;
    }
    const r = parsed.data;
    const p = this.pending.get(r.id);
    if (!p) return;
    this.pending.delete(r.id);
    if (!r.ok) {
      const error = r.name === 'PngDecodeError' ? new PngDecodeError(r.message) : new Error(r.message);
      p.reject(error);
    } else if (r.data.length !== r.width * r.height * 4) p.reject(new Error('png decode worker returned a wrong-sized image'));
    else p.resolve({ width: r.width, height: r.height, data: r.data });
  }

  /** Worker 坏了：在等的都失败，Worker 丢掉，下次再建 */
  private fail(error: Error): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    for (const p of all) p.reject(error);
  }
}

let shared: PngDecoder | null = null;

/** 解码一张 PNG（直通 alpha 的 RGBA8，顶部在前），在 Worker 里做 */
export function decodePngOffThread(png: Uint8Array): Promise<DecodedImage> {
  shared ??= new PngDecoder();
  return shared.decode(png);
}
