// 宿主一侧的引擎封装（docs/02-engine.md 2.3）：创建 Worker、Comlink 调用、看门狗、资源回调。
// 看门狗：load 10 秒，预览单帧 5 秒，导出单帧 30 秒没有进展就 terminate()，交给调用方重建 Worker。取素材的时间不算（PROGRESS_LIMIT）。
import type { HostCallbacks, TraceProgress } from '@allay/engine';
import {
  ContentBoundsSchema,
  LAYER_ASSET_PREFIX,
  type LayerModule,
  FrameStatsSchema,
  sameShaderProgram,
  type ContentBounds,
  type LivePaint,
  PaintHitsSchema,
  type PaintHits,
  type PaintPick,
  type Rig,
  type RigRequest,
  RigSchema,
  PaintSourceSchema,
  type PaintAt,
  type PaintSource,
  shaderIssueSchema,
  shaderProgramSchema,
  type ShaderProgram,
  type ShaderSettings,
  type ShaderPackData,
  LoadResultSchema,
  ScriptReportSchema,
  ScriptSamplesSchema,
  MAX_SCRIPT_SAMPLES,
  type ScriptReport,
  type ScriptSamples,
  TemplateDiagnosticSchema,
  diagnosticOf,
  type TemplateDiagnostic,
  type EngineMode,
  type FrameQuality,
  type FrameStats,
  type LoadRequest,
  type LoadResult,
  type Opaque,
  type ParamValues,
  type ResourceKind,
  type ResourcePayload,
  type ThumbRequest,
} from '@allay/template-sdk';
import * as Comlink from 'comlink';
import { z } from 'zod';
import { hasGlHost, openShaderPort } from './gl-port';
import { createEngineWorker } from './create-worker';
import { payloadBuffers } from './payload-buffers';
import { VideoAccess } from './video-client';
import { analyzeTemplateCode } from '../../shared/template-code';
import { prepareLayerModules, templateLayerAsset } from './layer-modules';
import type { EngineWorkerApi } from './worker-api';

export const WATCHDOG_MS = { load: 10_000, previewFrame: 5_000, exportFrame: 30_000 } as const;
/**
 * 开着光影时各项时限至少这么长。cold：装载要编译几十个程序，第一次画到某种几何时驱动还会再编译一次，慢的显卡要几十秒；
 * warm：引擎报告光影确实画出过方块以后，留够换场景时新增的几何再编译的时间，模板写出死循环时仍能较快发现
 */
export const SHADER_WATCHDOG_MS = { off: 0, cold: 90_000, warm: 20_000 } as const;
/**
 * 初始化的时限。所有引擎共用一个显卡进程：另一个引擎正在编译光影时，新引擎建 WebGL 上下文要排在它后面。
 * 这一步不运行模板代码，不会遇到死循环，所以给足时间
 */
export const INIT_WATCHDOG_MS = 90_000;
/**
 * 大的动画光取素材就要十几秒，不是卡死：时限到了、这一段里宿主替 Worker 取过素材，就再等一段。
 * 模板可以一直要新素材来躲开看门狗，所以一次调用总共最多是时限的这么多倍
 */
export const PROGRESS_LIMIT = 30;
/** 高质量渲染多久没有进展就算卡死。一帧要几十秒到几分钟，按上次报进度算；编译着色器那一段最长 */
export const TRACE_STALL_MS = 180_000;
const TracedFrameSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), pixels: z.instanceof(ArrayBuffer) }),
  z.object({ ok: z.literal(false), reason: z.enum(['no-gpu', 'no-scene', 'shader', 'camera', 'out-of-memory', 'device-lost']), message: z.string().max(4000) }),
]);
export type TracedPixels = { ok: true; pixels: Uint8Array<ArrayBuffer> } | Extract<z.infer<typeof TracedFrameSchema>, { ok: false }>;
/** 高质量渲染一帧要画几十上百遍，4K 加运动模糊在慢显卡上可能要几分钟 */
export const HIGH_FRAME_MS = 600_000;
export type WatchdogTimeouts = { [K in keyof typeof WATCHDOG_MS]: number };

/** 模板在时限内没有返回：Worker 已被终止 */
export class EngineUnresponsiveError extends Error {
  /** watchdog 类诊断（H5）。Worker 已被终止，拿不到卡在哪一行 */
  readonly diagnostic: TemplateDiagnostic;

  constructor(
    readonly operation: string,
    timeoutMs = 0,
  ) {
    super(`engine did not respond to ${operation} in time`);
    this.name = 'EngineUnresponsiveError';
    this.diagnostic = { kind: 'watchdog', severity: 'error', code: 'unresponsive', message: this.message, operation, timeoutMs };
  }
}

/** Worker 自己挂了（脚本错误、显卡丢失等），或者已经被销毁 */
export class EngineCrashedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineCrashedError';
  }
}

export interface EngineHostOptions {
  mode: EngineMode;
  /** 模板库在取首帧前可撤回已经完成 setup 的封面。仅用于杂务引擎。 */
  compileOnFirstFrame?: boolean;
  /** 预览模式：页面上的 <canvas>，由这里 transferControlToOffscreen() 交给 Worker */
  canvas?: HTMLCanvasElement;
  resolveResource(kind: ResourceKind, id: string): Promise<ResourcePayload | null>;
  /** 导出核验子模板的实际代码和包内贴图。只在宿主侧调用，Worker 不能指定要装载的包。 */
  layerObserver?: {
    loadedLayers(modules: readonly LayerModule[], read: (id: string) => Promise<ResourcePayload | null>): void;
    layerImage(id: string, data: ResourcePayload | null): Promise<void>;
  };
  log?(level: 'debug' | 'warn' | 'error', message: string): void;
  timeouts?: Partial<WatchdogTimeouts>;
  /** 开发构建里打开（2.4） */
  strictDeterminism?: boolean;
  /** Worker 被看门狗终止或自己崩溃时调用一次 */
  onDead?(error: EngineUnresponsiveError | EngineCrashedError): void;
}

let workerSeq = 0;

export class EngineHost {
  readonly mode: EngineMode;
  private readonly worker: Worker;
  private readonly port: MessagePort;
  private readonly api: Comlink.Remote<EngineWorkerApi>;
  private timeouts: WatchdogTimeouts;
  /** 用户现在开着的光影包和选项 */
  private program?: ShaderProgram;
  private shaded: keyof typeof SHADER_WATCHDOG_MS = 'off';
  /** 发出过几次 load / setShader。引擎报告的次数对不上，就是更早的设定画的 */
  private shaderRevision = 0;
  /** 正在替 Worker 取的素材有几个；一共取完过几个 */
  private fetching = 0;
  private fetched = 0;
  private deadError: EngineUnresponsiveError | EngineCrashedError | null = null;
  private released = false;
  private rejectDeath!: (error: Error) => void;
  private readonly death: Promise<never>;
  private readonly videos: VideoAccess;
  private layerModules: readonly LayerModule[] = [];

  private async resource(kind: ResourceKind, id: string): Promise<ResourcePayload | null> {
    if (kind !== 'texture' || !id.startsWith(LAYER_ASSET_PREFIX)) return this.opts.resolveResource(kind, id);
    const payload = await this.readLayerImage(id);
    await this.opts.layerObserver?.layerImage(id, payload);
    return payload;
  }

  private async readLayerImage(id: string): Promise<ResourcePayload | null> {
    const asset = templateLayerAsset(id, this.layerModules);
    if (!asset) return null;
    const { createResolver } = await import('./resource-client');
    return createResolver(() => asset.assets)('texture', asset.id);
  }

  private constructor(private readonly opts: EngineHostOptions) {
    this.mode = opts.mode;
    this.videos = new VideoAccess(opts.mode === 'preview');
    this.timeouts = { ...WATCHDOG_MS, ...opts.timeouts };
    this.death = new Promise<never>((_resolve, reject) => {
      this.rejectDeath = reject;
    });
    // 没人等的时候不要报 unhandled rejection
    this.death.catch(() => undefined);
    this.worker = createEngineWorker(`engine-${opts.mode}-${++workerSeq}`);
    this.worker.addEventListener('error', (event) => {
      event.preventDefault();
      this.die(new EngineCrashedError(`engine worker error: ${event.message || 'unknown'}`));
    });
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    this.port.addEventListener('messageerror', () => this.die(new EngineCrashedError('engine worker sent an unreadable message')));
    this.api = Comlink.wrap<EngineWorkerApi>(this.port);
    this.worker.postMessage(port2, [port2]);
  }

  /** 建 Worker 并 init；预览模式要传 canvas */
  static async create(opts: EngineHostOptions): Promise<EngineHost> {
    const host = new EngineHost(opts);
    const callbacks: HostCallbacks = {
      resolveResource: async (kind, id) => {
        if (kind === 'video' && !host.videos.allows(id)) return null;
        host.fetching++;
        const payload = await host.resource(kind, id).finally(() => {
          host.fetching--;
          host.fetched++;
        });
        // 载荷交给 Worker 后在这里就不能再用了：调用方每次都要给一份新的（缓存里的要先复制）
        return payload ? Comlink.transfer(payload, payloadBuffers(payload)) : null;
      },
      videoFrame: async (id, index, edge) => {
        host.fetching++;
        try {
          const frame = await host.videos.frame(id, index, edge);
          return Comlink.transfer(frame, [frame.data.buffer as ArrayBuffer]);
        } finally {
          host.fetching--;
          host.fetched++;
        }
      },
      openShaderPort: async (raw) => {
        // Worker 里有模板脚本，它说了不算：用户开着光影时才给，而且只接到用户选的那个包。
        // 它报的包只用来核对：装到一半用户又换了包，旧的那次装载不能接到新包上
        const { program } = host;
        if (!program) throw new Error('no shader pack is enabled');
        if (!sameShaderProgram(program, shaderProgramSchema.parse(raw))) throw new Error('the shader pack has changed');
        const port = await openShaderPort(program);
        return Comlink.transfer(port, [port]);
      },
      log: (level, message) => opts.log?.(level, String(message).slice(0, 2000)),
      onShaderDrawn: (revision) => {
        if (host.shaded === 'cold' && revision === host.shaderRevision) host.shaded = 'warm';
      },
    };
    const canvas = opts.mode === 'preview' ? opts.canvas?.transferControlToOffscreen() : undefined;
    if (opts.mode === 'preview' && !canvas) throw new Error('preview engine needs a canvas');
    const init = {
      canvas, mode: opts.mode, strictDeterminism: opts.strictDeterminism === true, shaderPort: hasGlHost(),
      compileOnFirstFrame: opts.mode === 'utility' && opts.compileOnFirstFrame === true,
    };
    try {
      await host.call('init', Math.max(host.timeouts.load, INIT_WATCHDOG_MS), () => host.api.init(Comlink.transfer(init, canvas ? [canvas] : []), Comlink.proxy(callbacks)));
    } catch (error) {
      host.dispose();
      throw error;
    }
    return host;
  }

  get dead(): boolean {
    return this.deadError !== null;
  }

  usesVideo(id: string): boolean {
    return this.videos.allows(id);
  }

  /** 这一刻发起的调用给多长时间 */
  private limit(kind: keyof WatchdogTimeouts): number {
    return Math.max(this.timeouts[kind], SHADER_WATCHDOG_MS[this.shaded]);
  }

  /** 改看门狗时限，之后发起的调用生效（端到端测试在软件渲染下放宽用；产品不调用） */
  setTimeouts(timeouts: Partial<WatchdogTimeouts>): void {
    this.timeouts = { ...this.timeouts, ...timeouts };
  }

  /**
   * 预检源码（语法、不含 import），再装载模板并完成 setup。
   * 预检不过时抛 TemplateCodeError（带 compile 类诊断）；静态规则的提示附在结果的 diagnostics 里（H12）。
   */
  async load(req: LoadRequest): Promise<LoadResult> {
    const rules = await analyzeTemplateCode(req.code);
    req = await prepareLayerModules(req, rules);
    this.layerModules = req.layerModules ?? [];
    this.opts.layerObserver?.loadedLayers(this.layerModules, (id) => this.readLayerImage(id));
    this.videos.load(req);
    if (req.script) await analyzeTemplateCode(req.script);
    this.shaded = req.shader?.settings.enabled && req.shader.data ? 'cold' : 'off';
    this.program = this.shaded === 'off' ? undefined : req.shader!.settings;
    this.shaderRevision++;
    const result = LoadResultSchema.parse(await this.call('load', this.limit('load'), () => this.api.load(req)));
    return { ...result, diagnostics: rules };
  }

  async setShader(settings: ShaderSettings, data?: ShaderPackData | null) {
    this.shaded = settings.enabled ? 'cold' : 'off';
    this.program = settings.enabled ? settings : undefined;
    this.shaderRevision++;
    return shaderIssueSchema.optional().parse(await this.call('setShader', this.limit('load'), () => this.api.setShader(settings, data)));
  }

  /** script：换成这段动画脚本（和模板代码过同一套检查）；null 是去掉，不写是沿用 */
  async setParams(params: ParamValues, script?: string | null): Promise<LoadResult> {
    if (script) await analyzeTemplateCode(script);
    this.videos.update(params);
    return LoadResultSchema.parse(await this.call('setParams', this.limit('load'), () => this.api.setParams(params, script)));
  }

  /** 动画脚本现在控制着哪些属性、输出了什么 */
  async scriptReport(): Promise<ScriptReport | null> {
    return ScriptReportSchema.nullable().parse(await this.call('scriptReport', this.limit('previewFrame'), () => this.api.scriptReport()));
  }

  /** 脚本在这些时刻写出的值。分批取；取的途中才第一次写到的属性，前面几批没有，就从头再取 */
  async scriptSamples(times: readonly number[]): Promise<ScriptSamples | null> {
    for (let known = -1; ; ) {
      const parts: ScriptSamples[] = [];
      for (let i = 0; i < times.length; i += MAX_SCRIPT_SAMPLES) {
        const part = ScriptSamplesSchema.nullable().parse(await this.call('scriptSamples', this.limit('exportFrame'), () => this.api.scriptSamples(times.slice(i, i + MAX_SCRIPT_SAMPLES))));
        if (!part) return null;
        parts.push(part);
      }
      const last = parts.at(-1)!;
      if (last.known === known || parts.every((p) => p.known === last.known)) {
        const tracks = last.tracks.map((track, k) => {
          const values = new Float64Array(times.length);
          let at = 0;
          for (const p of parts) {
            values.set(p.tracks[k]!.values, at);
            at += p.tracks[k]!.values.length;
          }
          return { ...track, values };
        });
        return { ...last, tracks };
      }
      known = last.known;
    }
  }

  /** 图层现在用的贴图（在画面上画贴图用，docs/model-editor.md 1） */
  async paintSource(layer: string, at?: PaintAt): Promise<PaintSource> {
    return PaintSourceSchema.parse(await this.call('paintSource', this.limit('previewFrame'), () => this.api.paintSource(layer, at)));
  }

  /** 临时换上编辑中的贴图；null 换回原来的 */
  async setPaint(paint: LivePaint | null): Promise<void> {
    await this.call('setPaint', this.limit('previewFrame'), () => this.api.setPaint(paint));
  }

  /** 画面上的点落在贴图的哪些像素上 */
  async pickPaint(pick: PaintPick): Promise<PaintHits> {
    return PaintHitsSchema.parse(await this.call('pickPaint', this.limit('previewFrame'), () => this.api.pickPaint(pick)));
  }

  /** 模型图层的骨骼在画面上的位置（docs/model-editor.md“骨骼动作”） */
  async rig(request: RigRequest): Promise<Rig> {
    return RigSchema.parse(await this.call('rig', this.limit('previewFrame'), () => this.api.rig(request)));
  }

  /** 模板标出的内容各有多大 */
  async contentBounds(times?: readonly number[]): Promise<ContentBounds> {
    return ContentBoundsSchema.parse(await this.call('contentBounds', this.limit('previewFrame'), () => this.api.contentBounds(times)));
  }

  /** 取走装载之后才出现的警告：用到才装的图层缺了素材 */
  async warnings(): Promise<string[]> {
    return z.array(z.string()).parse(await this.call('warnings', this.limit('previewFrame'), () => this.api.warnings()));
  }

  async resize(width: number, height: number): Promise<void> {
    await this.call('resize', this.limit('previewFrame'), () => this.api.resize(width, height));
  }

  async render(t: number, quality?: FrameQuality): Promise<FrameStats> {
    return FrameStatsSchema.parse(await this.call('render', this.limit('previewFrame'), () => this.api.render(t, quality)));
  }

  /** 导出一帧：直通 alpha 的 RGBA8，第一行是顶部 */
  async renderFrame(index: number, quality: FrameQuality, opaque?: Opaque): Promise<Uint8Array<ArrayBuffer>> {
    const buf = await this.call('renderFrame', quality.render === 'high' && this.shaded !== 'off' ? HIGH_FRAME_MS : this.limit('exportFrame'), () => this.api.renderFrame(index, quality, opaque));
    if (!(buf instanceof ArrayBuffer)) throw new EngineCrashedError('renderFrame returned no pixels');
    return new Uint8Array(buf);
  }

  /**
   * 高质量渲染一帧（docs/path-tracing.md）。weights 是降噪网络的权重，会复制一份给 Worker。
   * 取消：dispose()，Worker 连同显卡上的东西一起结束
   */
  async renderTraced(index: number, samples: number, weights: ArrayBuffer, opaque?: Opaque, onProgress?: TraceProgress, quality?: FrameQuality): Promise<TracedPixels> {
    const raw: unknown = await this.call('renderTraced', TRACE_STALL_MS, async (alive): Promise<unknown> =>
      this.api.renderTraced(index, { samples, weights, quality }, opaque, Comlink.proxy<TraceProgress>((stage, done) => {
        alive();
        onProgress?.(stage, done);
      })),
    );
    const result = TracedFrameSchema.parse(raw);
    return result.ok ? { ok: true, pixels: new Uint8Array(result.pixels) } : result;
  }

  /** 方块、物品的缩略图（杂务或导出引擎） */
  async renderThumbnail(req: ThumbRequest): Promise<ImageBitmap> {
    const bitmap = await this.call('renderThumbnail', this.limit('exportFrame'), () => this.api.renderThumbnail(req));
    if (!(bitmap instanceof ImageBitmap)) throw new EngineCrashedError('renderThumbnail returned no image');
    return bitmap;
  }

  /** 同上，在 Worker 里编码成 PNG 再交回来，界面线程不做编码 */
  async renderThumbnailPng(req: ThumbRequest): Promise<Uint8Array<ArrayBuffer>> {
    const png = await this.call('renderThumbnailPng', this.limit('exportFrame'), () => this.api.renderThumbnailPng(req));
    if (!(png instanceof ArrayBuffer)) throw new EngineCrashedError('renderThumbnailPng returned no image');
    return new Uint8Array(png);
  }

  /** 诊断与测试用：画一帧预览并读回画布像素（预乘 alpha） */
  async readPreview(t: number): Promise<Uint8Array<ArrayBuffer>> {
    const buf = await this.call('readPreview', this.limit('previewFrame'), () => this.api.readPreview(t));
    if (!(buf instanceof ArrayBuffer)) throw new EngineCrashedError('readPreview returned no pixels');
    return new Uint8Array(buf);
  }

  /**
   * 确定性自检（2.4）：probe 帧渲染两次，中间穿插渲染 others。一致时为 null，否则是 determinism 类诊断。
   * 杂务或导出引擎；时限按每帧的导出时限累计。
   */
  async checkDeterminism(probe: number, others: number[], quality: FrameQuality): Promise<TemplateDiagnostic | null> {
    const budget = this.limit('exportFrame') * (others.length + 2);
    const result: unknown = await this.call('checkDeterminism', budget, async (): Promise<unknown> => this.api.checkDeterminism(probe, others, quality));
    return result === null ? null : TemplateDiagnosticSchema.parse(result);
  }

  /** 释放 GPU 资源并终止 Worker。可以重复调用 */
  dispose(): void {
    if (!this.deadError) {
      void this.api.dispose().catch(() => undefined);
      this.deadError = new EngineCrashedError('engine disposed');
      this.rejectDeath(this.deadError);
    }
    if (this.released) return;
    this.released = true;
    try {
      this.api[Comlink.releaseProxy]();
    } catch {
      // Worker 已经没了
    }
    this.port.close();
    this.worker.terminate();
  }

  private die(error: EngineUnresponsiveError | EngineCrashedError): void {
    if (this.deadError) return;
    this.deadError = error;
    this.port.close();
    this.worker.terminate();
    this.rejectDeath(error);
    this.opts.onDead?.(error);
  }

  /** 带看门狗的调用：超时就终止 Worker。fn 拿到的 alive 每调一次就重新计时 */
  private async call<T>(operation: string, timeoutMs: number, fn: (alive: () => void) => Promise<T>): Promise<T> {
    if (this.deadError) throw this.deadError;
    let settled = false;
    let rounds = 0;
    let seen = this.fetched;
    const expire = () => {
      // 这一轮里宿主一直没有替它取素材：是模板自己不返回
      if ((this.fetching === 0 && this.fetched === seen) || ++rounds >= PROGRESS_LIMIT) return this.die(new EngineUnresponsiveError(operation, timeoutMs));
      seen = this.fetched;
      timer = setTimeout(expire, timeoutMs);
    };
    let timer = setTimeout(expire, timeoutMs);
    const alive = () => {
      if (settled) return;
      clearTimeout(timer);
      rounds = 0;
      timer = setTimeout(expire, timeoutMs);
    };
    try {
      return await Promise.race([fn(alive), this.death]);
    } catch (error) {
      // Worker 交来的诊断是线程边界外的数据：不合 schema 就去掉（2.3 的校验约定）
      if (error && typeof error === 'object' && 'diagnostic' in error && !(error instanceof EngineUnresponsiveError)) {
        const valid = diagnosticOf(error);
        if (valid) (error as { diagnostic: unknown }).diagnostic = valid;
        else delete (error as { diagnostic?: unknown }).diagnostic;
      }
      throw error;
    } finally {
      settled = true;
      clearTimeout(timer);
    }
  }
}
