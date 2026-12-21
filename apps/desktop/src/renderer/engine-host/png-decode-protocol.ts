// 贴图 PNG 解码 Worker 的消息格式（性能第三轮 T-PERF-1）。
// 解码（DecompressionStream 解压加去滤波）原先跑在渲染进程主线程上，切到贴图多的模板时一次占几百毫秒；
// 现在放进一个专用 Worker，跑的还是同一份 @allay/assets 的 decodePng，像素逐字节一样。两边都用 zod 校验。
import { decodePng, type DecodedImage } from '@allay/assets';
import { z } from 'zod';

export const PngDecodeRequestSchema = z.strictObject({
  id: z.number().int().nonnegative(),
  png: z.instanceof(Uint8Array),
});
export type PngDecodeRequest = z.infer<typeof PngDecodeRequestSchema>;

export const PngDecodeResponseSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    id: z.number().int().nonnegative(),
    ok: z.literal(true),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    data: z.instanceof(Uint8Array),
  }),
  z.strictObject({
    id: z.number().int().nonnegative(),
    ok: z.literal(false),
    name: z.string().max(200),
    message: z.string().max(2000),
  }),
]);
export type PngDecodeResponse = z.infer<typeof PngDecodeResponseSchema>;

/** 浏览器自带的 zlib 解压（Worker 和主线程里都有；Node 18+ 也有，单元测试直接用） */
export async function inflateDeflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 主线程上解码（没有 Worker 的环境用，结果和 Worker 里的完全相同） */
export function decodePngHere(png: Uint8Array): Promise<DecodedImage> {
  return decodePng(png, inflateDeflate);
}

/**
 * Worker 处理一条请求：校验 → decodePng → 成功时把像素缓冲列进 transfer（零拷贝交回）。
 * 解码失败不抛，回一条 ok:false（名字和消息截断），由主线程那边还原成异常。
 */
export async function handlePngDecode(message: unknown): Promise<{ response: PngDecodeResponse; transfer: ArrayBuffer[] }> {
  const parsed = PngDecodeRequestSchema.safeParse(message);
  const id = parsed.success ? parsed.data.id : typeof (message as { id?: unknown } | null)?.id === 'number' ? Math.max(0, Math.trunc((message as { id: number }).id)) : 0;
  if (!parsed.success) return { response: { id, ok: false, name: 'TypeError', message: 'invalid png decode request' }, transfer: [] };
  try {
    const img = await decodePngHere(parsed.data.png);
    // 像素数组单独占一整块缓冲才能直接转移；否则复制一份（decodePng 目前总是新分配，这里只是保险）
    const whole = img.data.byteOffset === 0 && img.data.byteLength === img.data.buffer.byteLength && img.data.buffer instanceof ArrayBuffer;
    const data: Uint8Array<ArrayBuffer> = whole ? (img.data as Uint8Array<ArrayBuffer>) : new Uint8Array(img.data);
    return { response: { id, ok: true, width: img.width, height: img.height, data }, transfer: [data.buffer] };
  } catch (error) {
    const e = error instanceof Error ? error : new Error(String(error));
    return { response: { id, ok: false, name: e.name.slice(0, 200), message: e.message.slice(0, 2000) }, transfer: [] };
  }
}
