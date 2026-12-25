// 导出流程的渲染进程部分（docs/05-export.md 5.1）：新建导出 Worker 并 load，
// 然后逐帧握手：renderFrame(i) → window.allay.export.writeFrame(jobId, pixels)。
// 取消就终止导出 Worker 并让主进程杀掉 FFmpeg、删除 .partial。
// 这里只管“跑一次导出”；任务的编号、状态、命令在 exportTasks.ts。
import { frameCount } from '@allay/engine/frames';
import { loadShader } from '../../engine-host/shaders';
import { shaderIssueOf, type ShaderIssue, type ShaderSettings, type FrameQuality, type RenderMode, type OutputSettings, type ParamValues } from '@allay/template-sdk';
import { hasLitScene } from '../../../shared/animation/scene3d';
import type { ExportErrorCode, ExportFailure, ExportPreset, ExportStepResult } from '../../../shared/export';
import { ScriptProblem, scriptForRender } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { missingAssetsOf, renderFailureOf, type RenderFailureReason } from '../../engine-host/render-failure';
import { denoiserWeights, TracedRenderError, videoSamples } from '../../engine-host/path-trace';
import { createResolver, loadStamp } from '../../engine-host/resource-client';
import type { TemplateSource } from '../../templates/catalog';
import i18next from 'i18next';
import { reportMissingSounds, soundBank } from '../../audio/app-audio';
import { mixFrames, mixOffline } from '../../audio/mix';
import { notify } from '../../stores/noticeStore';
import { useUiStore } from '../../stores/uiStore';

/** 画质档位（02-engine.md 2.7） */
export const QUALITY_SUBFRAMES = { draft: 1, standard: 8, high: 16, ultra: 32 } as const;
export type QualityLevel = keyof typeof QUALITY_SUBFRAMES;

/** 能不能用路径追踪画（docs/path-tracing.md）：动画里有带灯光的三维场景。开着光影时归光影画 */
export function traceable(template: Pick<TemplateSource, 'animation'> | null, shader: ShaderSettings | undefined): boolean {
  return !shader?.enabled && !!template?.animation && hasLitScene(template.animation.doc);
}

/** 这个工程实际用哪种渲染方式。高质量对光影和带灯光的三维场景起作用，都没有时按实时画，不白白多等 */
export function renderMode(chosen: RenderMode | undefined, shader: ShaderSettings | undefined, template: Pick<TemplateSource, 'animation'> | null = null): RenderMode {
  return chosen === 'high' && (shader?.enabled || traceable(template, shader)) ? 'high' : 'realtime';
}

/** 导出时画一帧的办法：平常的画法，或者路径追踪 */
type DrawFrame = (index: number) => Promise<Uint8Array<ArrayBuffer>>;
async function frameDrawer(host: EngineHost, req: Pick<ExportRequest, 'shader' | 'template' | 'render'>, quality: FrameQuality, opaque?: { key: string }): Promise<DrawFrame> {
  if (req.render !== 'high' || !traceable(req.template, req.shader)) return (i) => host.renderFrame(i, quality, opaque);
  const weights = await denoiserWeights();
  const { samples } = videoSamples(quality);
  return async (i) => {
    const r = await host.renderTraced(i, samples, weights, opaque, undefined, quality);
    if (r.ok) return r.pixels;
    // 场景不是整段都在：没有它的帧照常画
    if (r.reason === 'no-scene') return host.renderFrame(i, { ...quality, render: 'realtime' }, opaque);
    throw new TracedRenderError(r.reason, r.message);
  };
}

export interface ExportRequest {
  template: TemplateSource;
  shader?: ShaderSettings;
  params: ParamValues;
  output: OutputSettings;
  preset: ExportPreset;
  quality: QualityLevel;
  /** 0–360 */
  shutterAngle: number;
  render: RenderMode;
  /** 绿幕的底色 #RRGGBB（只有绿幕 MP4 用） */
  key: string;
  /** 文件名（不含扩展名） */
  suggestedName: string;
}

export type ExportStage = 'preparing' | 'rendering' | 'muxing';

export interface ExportProgress {
  stage: ExportStage;
  written: number;
  total: number;
  /** 剩余时间（秒），用最近 20 帧的平均耗时估算（5.7）；还估不出来时为 null */
  etaSeconds: number | null;
}

export interface ExportDone {
  kind: 'done';
  jobId: string;
  path: string;
  frames: number;
  fps: number;
  duration: number;
  cutFrame: number | null;
  /** 剪辑点那一帧的最小 alpha（不透明预设和叠加层为 null） */
  cutMinAlpha: number | null;
  encoder: string | null;
  seconds: number;
  /** 有音轨（5.5）；没有能出声的 cue 时为假 */
  audio: boolean;
  /** 混音峰值超过 0 dBFS，整体压到了 −1 dBFS */
  peakNormalized: boolean;
  /** 有几个模型、结构不在库里，画面里没有画出来 */
  missing: number;
}

const FAILURE_CODES: Record<RenderFailureReason, ExportErrorCode> = {
  timeout: 'template-unresponsive',
  asset: 'asset-failed',
  'out-of-memory': 'render-out-of-memory',
  'device-lost': 'render-device-lost',
  crashed: 'template-failed',
  template: 'template-failed',
};

export type ExportOutcome = ExportDone | { kind: 'canceled' } | { kind: 'failed'; error: ExportFailure; frame: number | null; shaderIssue?: ShaderIssue };

/**
 * 每写完一帧后调用的闸门，只给自动化测试用（test-hooks 里的 pauseExportAfter）：让进度停在确定的一帧上（后面最多 WRITES_IN_FLIGHT - 1 帧可能已经发出），
 * 测试就不必假设“导出慢到来得及点取消”。正式运行时为 null，导出不等待任何东西。
 */
export type ExportGate = (written: number) => Promise<void>;
let exportGate: ExportGate | null = null;
export function setExportGate(gate: ExportGate | null): void {
  exportGate = gate;
}

/** 剩余时间：最近 20 帧的平均耗时 × 剩下的帧数 */
export class EtaEstimator {
  private readonly times: number[] = [];
  constructor(private readonly window = 20) {}
  /** 记一帧完成的时刻（毫秒） */
  mark(now: number): void {
    this.times.push(now);
    if (this.times.length > this.window + 1) this.times.shift();
  }
  eta(remaining: number): number | null {
    if (this.times.length < 2) return null;
    const span = this.times.at(-1)! - this.times[0]!;
    return ((span / (this.times.length - 1)) * remaining) / 1000;
  }
}

/** 直通 alpha 的 RGBA 里最小的 alpha */
export function minAlpha(pixels: Uint8Array): number {
  let min = 255;
  for (let i = 3; i < pixels.length; i += 4) {
    const a = pixels[i]!;
    if (a < min) {
      min = a;
      if (min === 0) break;
    }
  }
  return min;
}

/** 正式导出与剪辑点检查都重读本地内容。预览缓存不能掩盖已被删除、替换的包。 */
async function loadForExport(host: EngineHost, req: Pick<ExportRequest, 'shader' | 'template' | 'params' | 'output'>) {
  const shader = await loadShader(req.shader, true);
  if (shader?.settings.enabled && !shader.data) throw Object.assign(new Error('missing'), { shaderIssue: { code: 'missing' } });
  const loaded = await host.load({ manifest: req.template.manifest, code: req.template.code, params: req.params, output: req.output, resourceStamp: loadStamp(req.template.assets), shader, ...scriptForRender(req.template) });
  if (loaded.shaderIssue) throw Object.assign(new Error(loaded.shaderIssue.code), { shaderIssue: loaded.shaderIssue });
  return loaded;
}

/**
 * 同时在路上的 writeFrame 最多几个。1080p 一帧 8 MB，跨进程传一趟就要十几毫秒，比渲染和写 FFmpeg 都慢；
 * 等回执再渲染、再传下一帧时，几边轮流空等。主进程按到达顺序写（export-job.ts）。
 */
export const WRITES_IN_FLIGHT = 3;
/** 在路上的帧合计最多占多少内存：4K（33 MB 一帧）还能放 3 帧，最大的 4096×4096（64 MiB 一帧）只放 2 帧 */
const IN_FLIGHT_BYTES = 128 * 1024 * 1024;

export function writesInFlight(width: number, height: number): number {
  return Math.max(1, Math.min(WRITES_IN_FLIGHT, Math.floor(IN_FLIGHT_BYTES / (width * height * 4))));
}

/** at 是收到回执的时刻：估剩余时间用它，不用轮到处理它的时刻 */
type WriteOutcome = { frame: number; at: number } & ({ step: ExportStepResult } | { thrown: unknown });

export class ExportRun {
  private canceled = false;
  private resolveCanceled!: () => void;
  /** 取消时兑现：等待闸门时也要能被取消打断 */
  private readonly canceledSignal = new Promise<void>((resolve) => {
    this.resolveCanceled = resolve;
  });
  private host: EngineHost | null = null;
  private jobId: string | null = null;

  constructor(
    private readonly req: ExportRequest,
    private readonly onProgress: (p: ExportProgress) => void,
  ) {}

  /** 用户点了“取消”：终止导出 Worker，主进程杀掉 FFmpeg 并删掉临时文件 */
  async cancel(): Promise<void> {
    this.canceled = true;
    this.resolveCanceled();
    this.host?.dispose();
    if (this.jobId) await window.allay.export.cancel(this.jobId);
  }

  async run(): Promise<ExportOutcome> {
    const started = performance.now();
    const { req } = this;
    const quality: FrameQuality = { subframes: QUALITY_SUBFRAMES[req.quality], shutterAngle: req.shutterAngle, render: req.render };
    // 只有绿幕预设用不透明模式渲染（5.1 第 2 步）
    const opaque = req.preset === 'greenscreen-mp4' ? { key: req.key } : undefined;
    let frame: number | null = null;
    this.onProgress({ stage: 'preparing', written: 0, total: 0, etaSeconds: null });
    try {
      // 1. 导出 Worker：每次导出新建，用输出分辨率的离屏画布
      const assets = req.template.assets;
      const host = await EngineHost.create({ mode: 'export', resolveResource: createResolver(() => assets), strictDeterminism: import.meta.env.DEV });
      this.host = host;
      if (this.canceled) return { kind: 'canceled' };
      const loaded = await loadForExport(host, req);
      const total = frameCount(loaded.duration, req.output.fps);
      const cutFrame = loaded.cutTime === null ? null : Math.round(loaded.cutTime * req.output.fps);

      // 离线混音（5.5，M6b）：和预览同一段调度代码，变体是导出引擎写进 cue 的（与预览同一个选择）。
      // 四个预设都带音轨。没有能出声的 cue 时不加音轨；缺失或还没取回的音效静音并提示——导出过程中不联网
      if (this.canceled) return { kind: 'canceled' };
      // 空间音效：和预览同一个开关、同一份算法（schedule.ts 的 spatialFactors）
      const mix = await mixOffline(loaded.audioCues, mixFrames(total, req.output.fps), soundBank, { spatial: useUiStore.getState().settings.editor.spatialAudio });
      reportMissingSounds(mix.missing);
      if (mix.peakNormalized) notify('info', i18next.t('audio.peakNormalized'));

      // 2. 主进程：定位置、校验可写、需要时探测 H.264 编码器、启动 FFmpeg（有音轨时等 writeAudio 之后才启动）
      if (this.canceled) return { kind: 'canceled' };
      const start = await window.allay.export.start({
        preset: req.preset,
        width: req.output.width,
        height: req.output.height,
        fps: req.output.fps as 24 | 25 | 30 | 50 | 60,
        totalFrames: total,
        cutFrame,
        suggestedName: req.suggestedName,
        audio: mix.wav !== null,
      });
      if (!start.ok) return 'canceled' in start ? { kind: 'canceled' } : { kind: 'failed', error: start.error, frame: null };
      this.jobId = start.job.jobId;
      if (this.canceled) {
        await window.allay.export.cancel(start.job.jobId);
        return { kind: 'canceled' };
      }
      if (mix.wav) {
        const audio = await window.allay.export.writeAudio(start.job.jobId, mix.wav);
        if (!audio.ok) {
          this.jobId = null;
          return { kind: 'failed', error: audio.error, frame: null };
        }
        if (this.canceled) return { kind: 'canceled' };
      }

      // 3. 逐帧握手
      const draw = await frameDrawer(host, req, quality, opaque);
      const eta = new EtaEstimator();
      eta.mark(performance.now());
      let cutMinAlpha: number | null = null;
      this.onProgress({ stage: 'rendering', written: 0, total, etaSeconds: null });
      const jobId = start.job.jobId;
      // 队头是最早发出、还没确认的一帧。结果不论成败都兑现，免得排在后面的失败没人接
      const writes: Promise<WriteOutcome>[] = [];
      const maxWrites = writesInFlight(req.output.width, req.output.height);
      // 渲染失败时先等前面几帧的回执：它们里面有写失败的，要报的是那个更早的错误
      let renderFailure: { frame: number; error: unknown } | null = null;
      for (let i = 0; (i < total && !renderFailure) || writes.length > 0; i++) {
        if (i < total && !renderFailure) {
          frame = i;
          try {
            const pixels = await draw(i);
            if (this.canceled) return { kind: 'canceled' };
            if (i === cutFrame && !opaque) cutMinAlpha = minAlpha(pixels);
            writes.push(
              window.allay.export.writeFrame(jobId, pixels).then(
                (step) => ({ frame: i, at: performance.now(), step }),
                (thrown: unknown) => ({ frame: i, at: performance.now(), thrown }),
              ),
            );
          } catch (error) {
            if (this.canceled) return { kind: 'canceled' };
            renderFailure = { frame: i, error };
            continue;
          }
          if (writes.length < maxWrites) continue;
        }
        const wrote = await writes.shift()!;
        if (this.canceled) return { kind: 'canceled' };
        frame = wrote.frame;
        if ('thrown' in wrote) throw wrote.thrown;
        if (!wrote.step.ok) return { kind: 'failed', error: wrote.step.error, frame };
        const written = frame + 1;
        eta.mark(wrote.at);
        this.onProgress({ stage: 'rendering', written, total, etaSeconds: eta.eta(total - written) });
        if (exportGate) await Promise.race([exportGate(written), this.canceledSignal]);
        if (this.canceled) return { kind: 'canceled' };
      }
      if (renderFailure) {
        frame = renderFailure.frame;
        throw renderFailure.error;
      }
      frame = null;
      const missing = missingAssetsOf([...loaded.warnings, ...(await host.warnings())]).length;

      // 4. 封装
      this.onProgress({ stage: 'muxing', written: total, total, etaSeconds: 0 });
      const done = await window.allay.export.finish(jobId);
      this.jobId = null;
      if (!done.ok) return { kind: 'failed', error: done.error, frame: null };
      return {
        kind: 'done',
        jobId,
        path: done.path,
        frames: done.frames,
        fps: req.output.fps,
        duration: loaded.duration,
        cutFrame,
        cutMinAlpha,
        encoder: start.job.encoder,
        seconds: (performance.now() - started) / 1000,
        audio: mix.wav !== null,
        peakNormalized: mix.peakNormalized,
        missing,
      };
    } catch (error) {
      if (this.canceled) return { kind: 'canceled' };
      if (this.jobId) await window.allay.export.cancel(this.jobId).catch(() => undefined);
      const issue = shaderIssueOf(error);
      if (issue) return { kind: 'failed', error: { code: 'shader-failed', detail: JSON.stringify(issue) }, frame, shaderIssue: issue };
      const { reason, detail } = renderFailureOf(error);
      // 主进程把它写进日志
      console.error(`[export] ${reason}: ${detail}`);
      const code = error instanceof TracedRenderError && error.reason === 'no-gpu' ? 'render-no-gpu' : FAILURE_CODES[reason];
      return { kind: 'failed', error: { code, detail: error instanceof ScriptProblem ? error.text : detail }, frame };
    } finally {
      this.host?.dispose();
      this.host = null;
    }
  }
}

/** frameMs：按这套设置渲染一帧要多久，用来估总时长。没开光影时不量，为 null */
export type CoverResult = { kind: 'shader-failed'; issue: ShaderIssue } | { kind: 'overlay'; frameMs: number | null } | { kind: 'checked'; cutFrame: number; minAlpha: number; frameMs: number | null };

/**
 * 遮盖检查（5.8）：按输出分辨率、所选画质和快门角渲染剪辑点那一帧（直通 alpha），返回最小 alpha。
 * 不到 255 就在对话框里警告，但不阻止导出。叠加层模板没有剪辑点。
 * 开着光影时顺便量一帧的耗时：第一帧要等驱动编译，所以量第二帧。
 */
export async function coverCheck(req: Pick<ExportRequest, 'shader' | 'template' | 'params' | 'output' | 'quality' | 'shutterAngle' | 'render'>, signal: AbortSignal): Promise<CoverResult | null> {
  const assets = req.template.assets;
  const host = await EngineHost.create({ mode: 'export', resolveResource: createResolver(() => assets), strictDeterminism: import.meta.env.DEV });
  const abort = () => host.dispose();
  signal.addEventListener('abort', abort);
  try {
    if (signal.aborted) return null;
    const loaded = await loadForExport(host, req);
    const traced = req.render === 'high' && traceable(req.template, req.shader);
    // 遮不遮得住和用哪种画法无关：追踪一帧要好几秒，检查时照常画
    const quality: FrameQuality = { subframes: QUALITY_SUBFRAMES[req.quality], shutterAngle: req.shutterAngle, render: traced ? 'realtime' : req.render };
    const measure = async (index: number) => {
      if (traced) {
        // 只量一个子帧，乘上子帧数；第一次要编译着色器，量第二次
        const { subframes, samples } = videoSamples(quality);
        const weights = await denoiserWeights();
        for (let warm = 0; ; warm++) {
          const started = performance.now();
          const r = await host.renderTraced(index, samples, weights);
          if (!r.ok) return null;
          if (warm > 0) return (performance.now() - started) * subframes;
        }
      }
      if (!req.shader?.enabled) return null;
      const started = performance.now();
      await host.renderFrame(index, quality);
      return performance.now() - started;
    };
    if (loaded.cutTime === null) {
      const middle = Math.floor(frameCount(loaded.duration, req.output.fps) / 2);
      if (req.shader?.enabled) await host.renderFrame(middle, quality);
      const frameMs = await measure(middle);
      return signal.aborted ? null : { kind: 'overlay', frameMs };
    }
    const cutFrame = Math.round(loaded.cutTime * req.output.fps);
    const pixels = await host.renderFrame(cutFrame, quality);
    const frameMs = await measure(Math.max(0, cutFrame - 1));
    return signal.aborted ? null : { kind: 'checked', cutFrame, minAlpha: minAlpha(pixels), frameMs };
  } catch (error) {
    const issue = shaderIssueOf(error);
    return !signal.aborted && issue ? { kind: 'shader-failed', issue } : null;
  } finally {
    signal.removeEventListener('abort', abort);
    host.dispose();
  }
}
