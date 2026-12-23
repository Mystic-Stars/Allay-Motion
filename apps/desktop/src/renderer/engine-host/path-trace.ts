// 高质量渲染（docs/path-tracing.md）在宿主这一侧共用的东西：降噪网络的权重、画不了时的错误、视频每帧的采样数。
import weightsUrl from '@allay/engine/assets/oidn/rt_hdr_alb_nrm.tza?url';
import type { FrameQuality } from '@allay/template-sdk';
import type { TracedPixels } from './EngineHost';

/** 高质量渲染画不了。reason 决定给用户看哪句话 */
export class TracedRenderError extends Error {
  constructor(
    readonly reason: Extract<TracedPixels, { ok: false }>['reason'],
    message: string,
  ) {
    super(message);
    this.name = 'TracedRenderError';
  }
}

/** 降噪网络的权重，随应用打包 */
export async function denoiserWeights(): Promise<ArrayBuffer> {
  const response = await fetch(weightsUrl);
  if (!response.ok) throw new Error(`denoiser weights: ${response.status}`);
  return response.arrayBuffer();
}

/** 视频一帧合计的采样数，摊到各个子帧上 */
const VIDEO_SAMPLES = 64;
/** 一个子帧至少采这么多，再少降噪就抹掉细节了 */
const MIN_SAMPLES = 8;

export function videoSamples(quality: FrameQuality): { subframes: number; samples: number } {
  const subframes = quality.shutterAngle === 0 ? 1 : quality.subframes;
  return { subframes, samples: Math.max(MIN_SAMPLES, Math.ceil(VIDEO_SAMPLES / subframes)) };
}
