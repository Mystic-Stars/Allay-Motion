import type { z } from 'zod';
import { PngInput, PngOutput } from './png-protocol';

/** 高频预览和批量大图不能在界面线程执行整幅 PNG 滤波。转移原缓冲，取消时同时释放编码器。 */
export function encodePngInWorker(input: z.infer<typeof PngInput>, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  const job = PngInput.parse(input);
  const worker = new Worker(new URL('./png.worker.ts', import.meta.url), { type: 'module', name: 'cover-png' });
  let cancel: () => void;
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const fail = () => reject(new Error('PNG encoding failed'));
    cancel = () => reject(new DOMException('Canceled', 'AbortError'));
    signal?.addEventListener('abort', cancel, { once: true });
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const result = PngOutput.safeParse(event.data);
      if (result.success && result.data.buffer instanceof ArrayBuffer) resolve(result.data as Uint8Array<ArrayBuffer>);
      else fail();
    };
    worker.postMessage(job, [job.pixels.buffer as ArrayBuffer]);
  }).finally(() => {
    signal?.removeEventListener('abort', cancel);
    worker.terminate();
  });
}
