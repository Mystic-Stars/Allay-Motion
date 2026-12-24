// 本地连接的取帧：和预览、导出同一份引擎代码，在独立的杂务 Worker 里按工程现在的样子画，画完就销毁。
import type { FrameQuality } from '@allay/template-sdk';
import { resolveShared } from '../../shared/animation/resolve';
import { DOC_PARAM } from '../../shared/animation/schema';
import { viewedFrom, viewScene, type SceneView } from '../../shared/animation/view-from';
import { MAX_FRAME_EDGE, MAX_IMAGE_BYTES } from '../../shared/local-animation';
import { EngineHost, EngineUnresponsiveError } from '../engine-host/EngineHost';
import { layersUsing, missingAssetsOf } from '../engine-host/render-failure';
import { denoiserWeights, videoSamples } from '../engine-host/path-trace';
import { createResolver } from '../engine-host/resource-client';
import { loadShader } from '../engine-host/shaders';
import { openStill, STILL_FAST } from '../engine-host/still';
import { easeEval } from '../features/animation/easeEval';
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

/** 高质量渲染：时限和取消由 localTraced.ts 管，signal 取消时 Worker 连同显卡上的东西一起结束 */
export interface HighFrames { signal: AbortSignal; progress: HighProgress }
/** 降噪排在采样之后，进度里给它留的份额 */
const TRACE_SHARE = 0.95;

/** alive 返回 false（授权没了）时停下，返回 null；画面太大时返回 'too-large'。给了 high 就用路径追踪，画不了时抛错 */
export async function renderFrames(project: Project, locale: string, opts: FrameOptions, alive: () => boolean, high?: HighFrames) {
  const { template, params, output, exportSettings } = project;
  const quality: FrameQuality = opts.motionBlur ? { subframes: QUALITY_SUBFRAMES[exportSettings.quality], shutterAngle: exportSettings.shutterAngle, render: renderMode(exportSettings.render, project.shader) } : STILL_FAST;
  const shader = await loadShader(project.shader);
  high?.signal.throwIfAborted();
  const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
  // 停掉之后，正在等的调用以“引擎已停止”失败
  const stop = () => host.dispose();
  let late = false;
  const timer = high ? undefined : setTimeout(() => {
    late = true;
    stop();
  }, RENDER_TIMEOUT_MS);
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
    const draw = (t: number, at: number) => high && weights
      ? session.traced(t, { ...videoSamples(quality), weights, quality, onProgress: (stage, done) => high.progress(stage, (at + (stage === 'trace' ? done * TRACE_SHARE : stage === 'denoise' ? TRACE_SHARE : 0)) / opts.times.length) })
      : session.at(t, quality);
    const frames: Frame[] = [];
    for (const [at, t] of opts.times.entries()) {
      if (!alive()) return null;
      const image = await encode(await draw(t, at));
      if (!image) return 'too-large' as const;
      frames.push({ t, ...image });
    }
    const missing = missingAssetsOf([...session.warnings, ...(await host.warnings())]);
    const notes = missing.map((asset) => `Not drawn, because the ${asset.kind} is not in the library of the app: ${doc ? layersUsing(doc, asset).map((l) => l.id).join(', ') : ''}`.slice(0, 500));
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
