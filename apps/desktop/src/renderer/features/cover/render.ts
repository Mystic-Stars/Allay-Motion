// 渲染一张封面（docs/cover-maker.md 5、6）：在新的杂务 Worker 里装载当前的模板（动画、封面也是生成的模板），
// 渲染 t 所在的那一帧，不加运动模糊。不透明时用引擎的不透明模式合成背景（与绿幕导出同一条路，在线性空间里混合）。
// 画面与预览、导出走同一份模板代码（硬性规则 2、3、5）。
import { frameCount } from '@allay/engine/frames';
import type { ParamValues } from '@allay/template-sdk';
import { COVER_MAX_EDGE, type CoverFormat } from '../../../shared/cover';
import { EngineHost, type TracedPixels } from '../../engine-host/EngineHost';
import { createResolver, loadStamp } from '../../engine-host/resource-client';
import type { TemplateSource } from '../../templates/catalog';
import type { TraceProgress } from '@allay/engine';
import weightsUrl from '@allay/engine/assets/oidn/rt_hdr_alb_nrm.tza?url';
import { encodePng } from './png';

export interface CoverRenderRequest {
  source: TemplateSource;
  params: ParamValues;
  width: number;
  height: number;
  fps: number;
  /** 秒；按帧对齐 */
  t: number;
  locale: string;
  /** #RRGGBB：不透明，合成到这个底色上；null：透明（只有 PNG 能用） */
  background: string | null;
  /** 高质量渲染（docs/path-tracing.md）：每像素采样数；不给时是实时画质 */
  traced?: { samples: number; onProgress: TraceProgress };
  /** 取消：Worker 连同显卡上的东西一起结束，renderCover 以 AbortError 失败 */
  signal?: AbortSignal;
}

/** 高质量渲染画不了。reason 决定给用户看哪句话 */
export class CoverTraceError extends Error {
  constructor(
    readonly reason: Extract<TracedPixels, { ok: false }>['reason'],
    message: string,
  ) {
    super(message);
    this.name = 'CoverTraceError';
  }
}

/** 降噪网络的权重，随应用打包 */
async function denoiserWeights(): Promise<ArrayBuffer> {
  const response = await fetch(weightsUrl);
  if (!response.ok) throw new Error(`denoiser weights: ${response.status}`);
  return response.arrayBuffer();
}

export interface CoverPixels {
  width: number;
  height: number;
  /** sRGB 编码、直通 alpha 的 RGBA8，第一行是顶部 */
  pixels: Uint8Array;
}

/** 封面不加运动模糊：单子帧、快门角 0 */
const COVER_QUALITY = { subframes: 1, shutterAngle: 0 };

export async function renderCover(req: CoverRenderRequest): Promise<CoverPixels> {
  if (Math.max(req.width, req.height) > COVER_MAX_EDGE) throw new RangeError('cover is too large');
  req.signal?.throwIfAborted();
  const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => req.source.assets) });
  const stop = () => host.dispose();
  req.signal?.addEventListener('abort', stop);
  try {
    req.signal?.throwIfAborted();
    const output = { width: req.width, height: req.height, fps: req.fps };
    const loaded = await host.load({ manifest: req.source.manifest, code: req.source.code, params: req.params, output, resourceStamp: loadStamp(req.source.assets), locale: req.locale });
    const last = frameCount(loaded.duration, req.fps) - 1;
    const index = Math.min(last, Math.max(0, Math.round(req.t * req.fps)));
    const opaque = req.background ? { key: req.background } : undefined;
    if (req.traced) {
      const r = await host.renderTraced(index, req.traced.samples, await denoiserWeights(), opaque, req.traced.onProgress);
      if (!r.ok) throw new CoverTraceError(r.reason, r.message);
      return { width: req.width, height: req.height, pixels: r.pixels };
    }
    const pixels = await host.renderFrame(index, COVER_QUALITY, opaque);
    return { width: req.width, height: req.height, pixels };
  } catch (error) {
    // 取消时 Worker 被关掉，调用以“引擎已销毁”失败：换成取消
    req.signal?.throwIfAborted();
    throw error;
  } finally {
    req.signal?.removeEventListener('abort', stop);
    host.dispose();
  }
}

/** 编码：PNG 自己写（保留直通 alpha）；JPG 只接受不透明的画面，经 canvas 编码（alpha 全是 255，预乘不丢精度） */
export async function encodeCover(img: CoverPixels, format: CoverFormat, opts: { opaque: boolean; jpgQuality?: number }): Promise<Uint8Array<ArrayBuffer>> {
  if (format === 'png') return encodePng(img.pixels, img.width, img.height, { opaque: opts.opaque });
  if (!opts.opaque) throw new Error('JPG needs an opaque background');
  const canvas = new OffscreenCanvas(img.width, img.height);
  const g = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!g) throw new Error('2d context unavailable');
  g.putImageData(new ImageData(new Uint8ClampedArray(img.pixels.buffer as ArrayBuffer, img.pixels.byteOffset, img.pixels.byteLength), img.width, img.height), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: Math.min(1, Math.max(0.5, (opts.jpgQuality ?? 92) / 100)) });
  return new Uint8Array(await blob.arrayBuffer());
}
