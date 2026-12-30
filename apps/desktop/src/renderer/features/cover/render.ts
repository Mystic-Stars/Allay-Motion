// 渲染一张封面（docs/cover-maker.md 5、6）：在新的导出 Worker 里装载当前的模板（动画、封面也是生成的模板），
// 渲染 t 所在的那一帧，不加运动模糊。不透明时用引擎的不透明模式合成背景（与绿幕导出同一条路，在线性空间里混合）。
// 画面与预览、导出走同一份模板代码（硬性规则 2、3、5）。
import { frameCount } from '@allay/engine/frames';
import { shaderIssueOf, type ContentBounds, type ParamValues, type ShaderSettings } from '@allay/template-sdk';
import i18next from 'i18next';
import { COVER_MAX_EDGE, type CoverFormat } from '../../../shared/cover';
import { ScriptProblem, scriptForRender } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { denoiserWeights, TracedRenderError } from '../../engine-host/path-trace';
import { createResolver, loadStamp } from '../../engine-host/resource-client';
import { layersUsing, missingAssetsOf, renderFailureOf } from '../../engine-host/render-failure';
import { loadShader } from '../../engine-host/shaders';
import { budgetWarnings, structureIssueText } from '../../engine-host/structure-check';
import type { TemplateSource } from '../../templates/catalog';
import type { TraceProgress } from '@allay/engine';
import { encodePngInWorker } from './png-encoding';

export interface CoverRenderRequest {
  source: TemplateSource;
  params: ParamValues;
  width: number;
  height: number;
  fps: number;
  /** 秒；按帧对齐 */
  t: number;
  locale: string;
  shader?: ShaderSettings | undefined;
  /** 校对才读外框，不改变导出的像素。 */
  onBounds?: (bounds: ContentBounds, time: number) => void;
  /** #RRGGBB：不透明，合成到这个底色上；null：透明（只有 PNG 能用） */
  background: string | null;
  /** 高质量渲染（docs/path-tracing.md）：每像素采样数；不给时是实时画质 */
  traced?: { samples: number; onProgress: TraceProgress } | undefined;
  /** 取消：Worker 连同显卡上的东西一起结束，renderCover 以 AbortError 失败 */
  signal?: AbortSignal;
}

export interface CoverPixels {
  width: number;
  height: number;
  /** sRGB 编码、直通 alpha 的 RGBA8，第一行是顶部 */
  pixels: Uint8Array<ArrayBuffer>;
}

/** 封面不加运动模糊：单子帧、快门角 0 */
const COVER_QUALITY = { subframes: 1, shutterAngle: 0 };

export class CoverRenderProblem extends Error {}

export function coverProblemText(error: unknown): string {
  if (error instanceof CoverRenderProblem) return error.message;
  if (error instanceof ScriptProblem) return error.text;
  if (error instanceof TracedRenderError) return i18next.t(`cover.traceErrors.${error.reason}`);
  const issue = shaderIssueOf(error);
  if (issue) return `${i18next.t('export.errors.shaderFailed')} ${i18next.t(`shaders.issues.${issue.code}`)}`;
  return i18next.t(`preview.reasons.${renderFailureOf(error).reason}`);
}

export async function renderCover(req: CoverRenderRequest): Promise<CoverPixels> {
  if (Math.max(req.width, req.height) > COVER_MAX_EDGE) throw new RangeError('cover is too large');
  req.signal?.throwIfAborted();
  if (req.traced && req.shader?.enabled) throw new TracedRenderError('shader', 'shader packs cannot be path traced');
  const script = scriptForRender(req.source);
  // 和视频导出一样重新核实内容，并让引擎在光影编译或绘制失败时停止，避免保存降级的画面。
  const shader = await loadShader(req.shader, true);
  if (shader?.settings.enabled && !shader.data) throw Object.assign(new Error('missing'), { shaderIssue: { code: 'missing' } });
  req.signal?.throwIfAborted();
  const host = await EngineHost.create({ mode: 'export', resolveResource: createResolver(() => req.source.assets) });
  const stop = () => host.dispose();
  req.signal?.addEventListener('abort', stop);
  try {
    req.signal?.throwIfAborted();
    const output = { width: req.width, height: req.height, fps: req.fps };
    const loaded = await host.load({ manifest: req.source.manifest, code: req.source.code, params: req.params, output, resourceStamp: loadStamp(req.source.assets), locale: req.locale, shader, ...script });
    if (loaded.shaderIssue) throw Object.assign(new Error(loaded.shaderIssue.code), { shaderIssue: loaded.shaderIssue });
    const last = frameCount(loaded.duration, req.fps) - 1;
    const index = Math.min(last, Math.max(0, Math.round(req.t * req.fps)));
    const opaque = req.background ? { key: req.background } : undefined;
    let pixels: Uint8Array<ArrayBuffer>;
    if (req.traced) {
      const r = await host.renderTraced(index, req.traced.samples, await denoiserWeights(), opaque, req.traced.onProgress);
      if (!r.ok) throw new TracedRenderError(r.reason, r.message);
      pixels = r.pixels;
    } else pixels = await host.renderFrame(index, COVER_QUALITY, opaque);
    const warnings = [...loaded.warnings, ...(await host.warnings())];
    const doc = req.source.animation?.doc;
    const issue = budgetWarnings(warnings, doc)[0];
    if (issue) throw new CoverRenderProblem(structureIssueText(issue));
    const missing = missingAssetsOf(warnings);
    if (missing.length) {
      const names = missing.flatMap((asset) => doc ? layersUsing(doc, asset).map((l) => l.name) : []);
      throw new CoverRenderProblem(i18next.t('coverFlow.missing', { count: missing.length, names: names.slice(0, 3).join(', ') }));
    }
    if (req.onBounds) req.onBounds(await host.contentBounds(), Math.min(loaded.duration, index / req.fps));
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
export async function encodeCover(img: CoverPixels, format: CoverFormat, opts: { opaque: boolean; jpgQuality?: number; signal?: AbortSignal }): Promise<Uint8Array<ArrayBuffer>> {
  opts.signal?.throwIfAborted();
  if (format === 'png') return encodePngInWorker({ ...img, opaque: opts.opaque }, opts.signal);
  if (!opts.opaque) throw new Error('JPG needs an opaque background');
  const canvas = new OffscreenCanvas(img.width, img.height);
  const g = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!g) throw new Error('2d context unavailable');
  g.putImageData(new ImageData(new Uint8ClampedArray(img.pixels.buffer, img.pixels.byteOffset, img.pixels.byteLength), img.width, img.height), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: Math.min(1, Math.max(0.5, (opts.jpgQuality ?? 92) / 100)) });
  return new Uint8Array(await blob.arrayBuffer());
}
