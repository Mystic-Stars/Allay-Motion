// 本地连接的高质量取帧（render_frames 的 quality: high）。一张要几秒到几分钟，比客户端一次调用等得起的时间长，
// 所以同一时刻只有一个渲染在跑，调用最多等一会儿就先答复进度，客户端用同样的参数再调用就接着等同一个。
import type { AnimationIssue, AnimationResult } from '../../shared/local-animation';
import { TracedRenderError } from '../engine-host/path-trace';
import { renderFailureOf, type RenderFailureReason } from '../engine-host/render-failure';

/** 一次调用最多等这么久就先答复进度。客户端自己的时限通常是一分钟；取消也要等这次答复之后才收得到 */
export const HIGH_WAIT_MS = 20_000;
/** 合计最多画这么久 */
export const HIGH_LIMIT_MS = 300_000;
/** 答复进度之后这么久没人再来问，就当客户端不要了 */
export const HIGH_IDLE_MS = 60_000;

export type HighStage = 'prepare' | 'trace' | 'denoise';
/** done：全部画面里完成的比例 */
export type HighProgress = (stage: HighStage, done: number) => void;
type Stopped = 'timeout' | 'busy' | 'unavailable';
interface Job {
  owner: object;
  key: string;
  stage: HighStage;
  progress: number;
  result: Promise<AnimationResult>;
  stop(why: Stopped): void;
  /** 有调用在等时不算没人要 */
  idle: ReturnType<typeof setTimeout> | undefined;
}
let job: Job | null = null;

const failed = (error: 'unsupported' | 'timeout', message: string): AnimationResult => ({ error, issues: [{ path: 'quality', message } satisfies AnimationIssue] });
export const SHADER_ON = failed('unsupported', 'The project has a shader pack turned on, and high quality works only without one. Use quality realtime, which draws with the shader pack, or ask the user to turn it off.');

/** 画不了的原因。只用固定的句子，不转发内部的错误文字 */
const REASONS: Record<TracedRenderError['reason'], string> = {
  'no-gpu': 'The graphics card of this computer cannot do high quality rendering.',
  'no-scene': 'Nothing at this time can be rendered in high quality. It needs a visible 3D scene with a light layer and a perspective camera.',
  shader: 'High quality does not work together with a shader pack.',
  camera: 'High quality needs a perspective camera. Set camera.type to perspective.',
  'out-of-memory': 'The graphics card ran out of memory. Try a smaller maxEdge or a simpler scene.',
  'device-lost': 'The graphics card stopped responding during the render. Try again later with a smaller maxEdge.',
};
/** 画到一半失败的原因。素材的 ID 不交给客户端 */
const FAILURES: Record<RenderFailureReason, string> = {
  timeout: 'The renderer stopped responding and was closed. Try fewer times or a smaller maxEdge.',
  asset: 'A model, structure or texture that is needed at this time could not be read, so nothing was rendered rather than a picture with parts missing. Try again.',
  'out-of-memory': REASONS['out-of-memory'],
  'device-lost': REASONS['device-lost'],
  crashed: 'The renderer stopped unexpectedly. Try again with a smaller maxEdge.',
  template: 'The animation failed while drawing',
};

/** 取帧失败时给客户端的答复；原因同时写进日志 */
export function drawFailure(error: unknown): AnimationResult {
  const { reason, detail } = renderFailureOf(error);
  console.error(`[local] render failed, ${reason}: ${detail}`);
  const message = reason === 'template' ? `${FAILURES.template}: ${detail.replace(/[0-9a-f]{32,}/g, '…')}`.slice(0, 500) : FAILURES[reason];
  return { error: reason === 'timeout' ? 'timeout' : 'failed', issues: [{ path: 'times', message }] };
}

const TIMEOUT = `The render did not finish within ${HIGH_LIMIT_MS / 1000} seconds and was stopped. Try one time, a smaller maxEdge, or no motionBlur.`;

/**
 * 画，或者接着等同样参数（key）的那一个。参数不同时停掉原来的，画新的。
 * render 要在 signal 取消时尽快停下，并把进度报给 progress
 */
export async function renderHigh(owner: object, key: string, blocked: () => boolean, render: (signal: AbortSignal, progress: HighProgress) => Promise<AnimationResult>): Promise<AnimationResult> {
  if (job && (job.owner !== owner || job.key !== key)) job.stop('unavailable');
  const current = (job ??= start(owner, key, blocked, render));
  clearTimeout(current.idle);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<null>((resolve) => { timer = setTimeout(resolve, HIGH_WAIT_MS, null); });
  const result = await Promise.race([current.result, wait]);
  clearTimeout(timer);
  if (result) {
    if (job === current) job = null;
    return result;
  }
  // 画完了没人来取也一样丢掉
  current.idle = setTimeout(() => current.stop('unavailable'), HIGH_IDLE_MS);
  return { rendering: { stage: current.stage, progress: current.progress } };
}

/** 停掉这个授权的渲染；没有在画的返回 false */
export function stopHigh(owner: object): boolean {
  if (job?.owner !== owner) return false;
  job.stop('unavailable');
  return true;
}

function start(owner: object, key: string, blocked: () => boolean, render: (signal: AbortSignal, progress: HighProgress) => Promise<AnimationResult>): Job {
  const abort = new AbortController();
  let why: Stopped = 'unavailable';
  const made: Job = {
    owner, key, stage: 'prepare', progress: 0, idle: undefined, result: Promise.resolve({ error: 'failed' }),
    stop(reason) {
      if (!abort.signal.aborted) why = reason;
      abort.abort();
      clearTimeout(made.idle);
      if (job === made) job = null;
    },
  };
  const limit = setTimeout(() => made.stop('timeout'), HIGH_LIMIT_MS);
  // 用户开始导出：把显卡让出来
  const watch = setInterval(() => { if (blocked()) made.stop('busy'); }, 500);
  const stopped = new Promise<AnimationResult>((resolve) => {
    abort.signal.addEventListener('abort', () => resolve(why === 'timeout' ? failed('timeout', TIMEOUT) : { error: why }), { once: true });
  });
  const progress: HighProgress = (stage, done) => {
    made.stage = stage;
    made.progress = Math.max(made.progress, Math.min(1, done));
  };
  const drawn = render(abort.signal, progress).catch((error: unknown): AnimationResult => {
    if (error instanceof TracedRenderError) return failed('unsupported', REASONS[error.reason]);
    return abort.signal.aborted ? { error: 'failed' } : drawFailure(error);
  });
  made.result = Promise.race([drawn, stopped]).finally(() => { clearTimeout(limit); clearInterval(watch); });
  return made;
}
