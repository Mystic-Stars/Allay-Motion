// 本地连接的取帧：和预览、导出同一份引擎代码，在独立的杂务 Worker 里按工程现在的样子画，画完就销毁。
import type { FrameQuality, TemplateDiagnostic } from '@allay/template-sdk';
import { resolveShared } from '../../shared/animation/resolve';
import { DOC_PARAM } from '../../shared/animation/schema';
import { viewedFrom, viewScene, type SceneView } from '../../shared/animation/view-from';
import { MAX_FRAME_EDGE, MAX_IMAGE_BYTES } from '../../shared/local-animation';
import { EngineCrashedError, EngineHost, EngineUnresponsiveError } from '../engine-host/EngineHost';
import { layersUsing, missingAssetsOf, renderFailureOf } from '../engine-host/render-failure';
import { budgetWarnings } from '../engine-host/structure-check';
import { denoiserWeights, videoSamples } from '../engine-host/path-trace';
import { createResolver } from '../engine-host/resource-client';
import { loadShader } from '../engine-host/shaders';
import { openStill, STILL_FAST } from '../engine-host/still';
import { easeEval } from '../features/animation/easeEval';
import { renderQualityNotes } from '../features/animation/qualityReview';
import { QUALITY_SUBFRAMES, renderMode } from '../features/export/exportRunner';
import type { useProjectStore } from '../stores/projectStore';
import type { TemplateSource } from '../templates/catalog';
import type { HighProgress } from './localTraced';

type Project = ReturnType<typeof useProjectStore.getState> & { template: TemplateSource };
export interface FrameOptions {
  times: number[];
  maxEdge?: number | undefined;
  background?: string | undefined;
  motionBlur?: boolean | undefined;
  /** 换一个角度看三维场景 */
  view?: SceneView | undefined;
}
interface Frame { t: number; mimeType: 'image/png' | 'image/webp'; data: string }

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** 无损的 PNG 优先；太大（满屏噪点的画面）时改用 WebP，还太大就放弃 */
async function encode(image: ImageData): Promise<Omit<Frame, 't'> | null> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2d context unavailable');
  g.putImageData(image, 0, 0);
  for (const mimeType of ['image/png', 'image/webp'] as const) {
    const blob = await canvas.convertToBlob({ type: mimeType, quality: 0.9 });
    if (blob.type === mimeType && blob.size <= MAX_IMAGE_BYTES) return { mimeType, data: base64(new Uint8Array(await blob.arrayBuffer())) };
  }
  return null;
}

/** 比主进程等结果的时限（180 秒）短：到时间就停掉 Worker，不留没人要的渲染 */
const RENDER_TIMEOUT_MS = 150_000;
const MAX_NOTES = 20;
/** 显卡中断、Worker 崩溃之后隔多久重画。Chromium 重启显卡进程要几百毫秒，新的 Worker 自己还会再等 3 秒 */
const REDRAW_AFTER_MS = 500;

/** 高质量渲染：时限和取消由 localTraced.ts 管，signal 取消时 Worker 连同显卡上的东西一起结束 */
export interface HighFrames { signal: AbortSignal; progress: HighProgress }
/** 降噪排在采样之后，进度里给它留的份额 */
const TRACE_SHARE = 0.95;

/**
 * alive 返回 false（授权没了）时停下，返回 null；画面太大时返回 'too-large'。给了 high 就用路径追踪，画不了时抛错。
 * 画到一半显卡中断、Worker 崩溃的，换一个新的 Worker 重画一次：多半是显卡进程刚重启，马上就好。只重画一次，
 * 因为也可能就是这个画面太重；高质量渲染不重画，一次就要几分钟
 */
export async function renderFrames(project: Project, locale: string, opts: FrameOptions, alive: () => boolean, high?: HighFrames) {
  const until = performance.now() + RENDER_TIMEOUT_MS;
  try {
    return await draw(project, locale, opts, alive, RENDER_TIMEOUT_MS, high);
  } catch (error) {
    const { reason, detail } = renderFailureOf(error);
    if (high || (reason !== 'device-lost' && reason !== 'crashed')) throw error;
    // 主进程只把错误级别的写进日志
    console.error(`[local] ${reason}, drawing again: ${detail}`);
    await new Promise((resolve) => setTimeout(resolve, REDRAW_AFTER_MS));
    return alive() ? draw(project, locale, opts, alive, until - performance.now()) : null;
  }
}

/** 建 Worker。已经等过显卡进程重启还是没有 WebGL 的，算显卡的问题，不是动画的 */
async function openHost(template: TemplateSource): Promise<EngineHost> {
  try {
    return await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
  } catch (error) {
    if (error instanceof EngineUnresponsiveError || error instanceof EngineCrashedError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic: TemplateDiagnostic = { kind: 'render', severity: 'error', code: 'device-lost', message: message.slice(0, 500) };
    throw Object.assign(new Error(message, { cause: error }), { diagnostic });
  }
}

async function draw(project: Project, locale: string, opts: FrameOptions, alive: () => boolean, limitMs: number, high?: HighFrames) {
  const { template, params, output, exportSettings } = project;
  const quality: FrameQuality = opts.motionBlur ? { subframes: QUALITY_SUBFRAMES[exportSettings.quality], shutterAngle: exportSettings.shutterAngle, render: renderMode(exportSettings.render, project.shader) } : STILL_FAST;
  const shader = await loadShader(project.shader);
  high?.signal.throwIfAborted();
  const host = await openHost(template);
  // 停掉之后，正在等的调用以“引擎已停止”失败
  const stop = () => host.dispose();
  let late = false;
  const timer = high ? undefined : setTimeout(() => {
    late = true;
    stop();
  }, limitMs);
  high?.signal.addEventListener('abort', stop);
  try {
    high?.signal.throwIfAborted();
    const open = (values: typeof params) => openStill(host, {
      source: template, params: values, ...output, maxEdge: Math.min(MAX_FRAME_EDGE, opts.maxEdge ?? 640), locale,
      ...(shader && { shader }), ...(opts.background && { opaque: { key: opts.background } }),
    });
    let session = await open(params);
    const doc = template.animation?.doc;
    const scene = opts.view && doc ? viewScene(doc, opts.view.target) : null;
    if (opts.view && doc && scene) {
      // 先按原样装一次，量出结构和文字有多大，再换成对准它们的临时文档。只换这个 Worker 里的参数，工程不动
      const seen = viewedFrom(doc, resolveShared(doc), scene, opts.view, opts.times, output, easeEval, await host.contentBounds(opts.times));
      session = await open({ ...params, [DOC_PARAM]: JSON.stringify(seen) });
    }
    const weights = high && await denoiserWeights();
    const one = (t: number, at: number) => high && weights
      ? session.traced(t, { ...videoSamples(quality), weights, quality, onProgress: (stage, done) => high.progress(stage, (at + (stage === 'trace' ? done * TRACE_SHARE : stage === 'denoise' ? TRACE_SHARE : 0)) / opts.times.length) })
      : session.at(t, quality);
    const frames: Frame[] = [];
    for (const [at, t] of opts.times.entries()) {
      if (!alive()) return null;
      const image = await encode(await one(t, at));
      if (!image) return 'too-large' as const;
      frames.push({ t, ...image });
    }
    const warnings = [...session.warnings, ...(await host.warnings())];
    const missing = missingAssetsOf(warnings);
    const notes = missing.map((asset) => `Not drawn, because the ${asset.kind} is not in the library of the app: ${doc ? layersUsing(doc, asset).map((l) => l.id).join(', ') : ''}`.slice(0, 500));
    for (const issue of budgetWarnings(warnings, doc)) {
      notes.push(`Layer ${issue.layerId} was omitted. Its structure exceeds ${issue.limit} ${issue.kind === 'drawCalls' ? 'draw calls' : 'triangles'}. ${issue.shatter ? 'Disable shatter or use a smaller area.' : 'Use a smaller area.'}`);
    }
    // 换角度后画幅、可见图层都已不同，只有使用工程镜头时才附送抽查结果。
    if (doc && !opts.view && alive()) notes.push(...await renderQualityNotes(doc, output, opts.times, MAX_NOTES - notes.length, alive));
    if (!alive()) return null;
    return { width: session.width, height: session.height, frames, ...(notes.length > 0 && { notes: notes.slice(0, MAX_NOTES) }) };
  } catch (error) {
    if (late) throw new EngineUnresponsiveError('render_frames', RENDER_TIMEOUT_MS);
    throw error;
  } finally {
    clearTimeout(timer);
    high?.signal.removeEventListener('abort', stop);
    host.dispose();
  }
}
