// 预览引擎的控制器（docs/02-engine.md 2.2、2.3）：常驻的预览 Worker、画布、只保留最新的预览请求、
// 看门狗触发后重建 Worker。画布由这里创建和替换（一个 <canvas> 只能 transferControlToOffscreen 一次），
// React 只提供放画布的容器。
// 模板开发模式的热重载（H9）也在这里：trySwap 在备用 Worker（新的画布）里试载、试渲当前帧，成功才换上去。
import { loadShader, readShader } from '../../engine-host/shaders';
import type { AnimationDoc } from '../../../shared/animation/schema';
import type { FrameStats } from '@allay/template-sdk';
import type { LivePaint, LoadResult, PaintAt, PaintHits, PaintPick, PaintSource, ParamValues, Rig, RigRequest, ShaderSettings } from '@allay/template-sdk';
import { EngineCrashedError, EngineHost, EngineUnresponsiveError, type EngineHostOptions, type WatchdogTimeouts } from '../../engine-host/EngineHost';
import { layersUsing, missingAssetsOf, renderFailureOf } from '../../engine-host/render-failure';
import { budgetWarnings, structureIssueText } from '../../engine-host/structure-check';
import { createResolver, loadStamp } from '../../engine-host/resource-client';
import type { AssetSource, TemplateSource } from '../../templates/catalog';
import { TemplateCodeError } from '../../../shared/template-code';
import i18next from 'i18next';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore, type PreviewStatus } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { previewActivity } from './activity';
import { PreviewScript, type ScriptPick } from './previewScript';
import { scriptCodeOf, scriptForRender } from '../../engine-host/anim-script';
import { loadIssuesOf } from './loadIssues';

interface Viewport {
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class PreviewEngine {
  private readonly script = new PreviewScript();
  /** 现在的 Worker 里装的（正在装的）脚本 */
  private scriptPick: ScriptPick | null = null;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private readonly frameListeners = new Set<(source: HTMLCanvasElement) => void>();
  private renderedRevision = -1;
  private renderedView = -1;
  private lastStats: FrameStats | null = null;
  private host: EngineHost | null = null;
  private creating: Promise<void> | null = null;
  private viewport: Viewport | null = null;
  private appliedSize = '';
  private generation = 0;
  private loadedRevision = -1;
  private loadedParams?: ParamValues;
  private loadedShader?: ShaderSettings;
  private hasShaderData = false;
  /** 正在装载的工程版本：同一版本不重复装载 */
  private loadingRevision = -1;
  /** 已装载、正在装载时用的 resourceStamp：资源栈变了要重新装载（引擎据此清空贴图缓存） */
  private loadedStamp = '';
  /** 上一次量内容大小时的内容 */
  private measured: { host: EngineHost; key: string } | null = null;
  private loadingStamp = '';
  /** 已装载的模板与输出的版本（projectStore.structureRevision）：没变时改参数走 setParams，不重新装载代码 */
  private loadedStructure = -1;
  /** 当前 Worker 里有一个装载成功的模板（loadedRevision 可能是 -1：热重载换上去之后参数还要再推一次） */
  private hasLoaded = false;
  /** 装载进行中又来了新的工程版本：做完这一次再来一次（同一时刻最多一个在途的装载） */
  private busy = false;
  private again = false;
  private scheduled = false;
  /** 高质量预览（6.4 播放条右侧的开关）：预览也做子帧累积 */
  quality: { subframes: number; shutterAngle: number } | undefined = undefined;
  private rendering = false;
  /** 画某一刻出错之前的状态：换个时刻画成功了就回到它 */
  private beforeFailure: PreviewStatus | null = null;
  private pendingTime: number | null = null;
  /** 看门狗之后不自动重新装载同一个模板，等用户点“重试” */
  private holdLoad = false;
  private timeouts: Partial<WatchdogTimeouts> = {};

  /** 改看门狗时限：当前的引擎立即生效，之后重建的也沿用（只给端到端测试用） */
  setTimeouts(timeouts: Partial<WatchdogTimeouts>): void {
    this.timeouts = { ...this.timeouts, ...timeouts };
    this.host?.setTimeouts(timeouts);
  }
  /** 正在画的贴图（features/animation/paintSession.ts）；Worker 重建后要再交一次 */
  private paint: LivePaint | null = null;
  private paintHost: EngineHost | null = null;
  private painting = false;
  private paintDirty = false;

  /** 换上编辑中的贴图，null 换回原来的。连着来时只交最新的 */
  setPaint(paint: LivePaint | null): void {
    this.paint = paint;
    this.paintDirty = true;
    if (!this.painting) void this.pushPaint();
  }

  private async pushPaint(): Promise<void> {
    this.painting = true;
    try {
      while (this.paintDirty && this.host && this.hasLoaded) {
        const host = this.host;
        this.paintDirty = false;
        await host.setPaint(this.paint);
        this.paintHost = host;
        this.requestRender(useTransportStore.getState().time);
      }
    } catch (error) {
      this.handleError(error);
    } finally {
      this.painting = false;
    }
  }

  /** 参数或工作视图切换时，已装载的场景可能还不是屏幕上的那一版。 */
  get paintReady(): boolean {
    const revision = useProjectStore.getState().revision;
    return !!this.host && this.hasLoaded && this.loadedRevision === revision && this.renderedRevision === revision
      && this.renderedView === this.viewSeq && this.loadedView === this.viewSeq;
  }

  async paintSource(layer: string, at?: PaintAt): Promise<PaintSource> {
    return this.host && this.hasLoaded ? this.host.paintSource(layer, at) : [];
  }

  async pickPaint(pick: PaintPick): Promise<PaintHits> {
    if (!this.host) throw new Error('preview engine not ready');
    return this.host.pickPaint(pick);
  }

  async rig(request: RigRequest): Promise<Rig> {
    return this.host && this.hasLoaded ? this.host.rig(request) : { bones: [], hit: null };
  }

  /** 正在装载或已装载的模板的 asset: 来源（引擎要模板自带的图片时从这里读） */
  private assets: AssetSource | null = null;
  private readonly resolveResource = createResolver(() => this.assets);

  /** 预览区挂载时交来容器；卸载时传 null */
  mount(container: HTMLElement | null): void {
    if (container === this.container) return;
    this.container = container;
    if (container && this.canvas) container.replaceChildren(this.canvas);
    if (container && !this.host && !this.creating) void this.recreate();
  }

  /** 只通知已画好的预览。重新展开缩略图时即使播放头停着，也能直接使用最后一帧。 */
  observeFrames(listener: (source: HTMLCanvasElement) => void): () => void {
    this.frameListeners.add(listener);
    if (this.canvas && this.renderedRevision === useProjectStore.getState().revision) listener(this.canvas);
    return () => { this.frameListeners.delete(listener); };
  }

  /** 预览性能面板只看当前工程、当前视图的最后一帧。复用 Worker 已返回的计时，不另画一帧。 */
  get frameStats(): FrameStats | null {
    return this.renderedView === this.viewSeq && this.renderedRevision === useProjectStore.getState().revision ? this.lastStats : null;
  }

  /** 预览区大小变了：CSS 尺寸和设备像素尺寸（已按输出分辨率封顶） */
  setViewport(viewport: Viewport): void {
    this.viewport = viewport;
    void this.applyViewport();
  }

  /** 当前工程（模板、参数、输出）变了：重新装载或改参数。每个动画帧最多一次（1.7） */
  reload(): void {
    if (this.holdLoad || this.scheduled) return;
    this.scheduled = true;
    // 排了装载：模板库的封面先让路（preview/activity.ts）
    previewActivity.pulse();
    requestAnimationFrame(() => {
      this.scheduled = false;
      void this.loadCurrent();
    });
  }

  /** 换个角度看（features/animation/stageTools.ts）：装载前改一下交给引擎的参数。工程、导出和给外部取的画面都不经过这里 */
  private view: (params: ParamValues) => ParamValues = (params) => params;
  private viewSeq = 0;
  private loadedView = 0;
  private loadingView = 0;
  setView(view: (params: ParamValues) => ParamValues): void {
    this.view = view;
  }

  viewChanged(): void {
    this.viewSeq++;
    this.reload();
  }

  /** 删除或重新导入同一条视频时，工程参数和资源栈都没变，也要重新 setup。 */
  videoChanged(id: string): void {
    if (this.host?.usesVideo(id)) this.viewChanged();
  }

  /** 高质量预览开关 */
  setQuality(quality: { subframes: number; shutterAngle: number } | undefined): void {
    this.quality = quality;
    this.requestRender(useTransportStore.getState().time);
  }

  /** 错误卡片上的“重试” */
  retry(): void {
    this.holdLoad = false;
    this.hasLoaded = false;
    this.loadedRevision = -1;
    this.loadingRevision = -1;
    // 正在建 Worker 时不再建第二个：建好后它会装载当前工程
    if (this.creating) return;
    if (!this.host) void this.recreate();
    else void this.loadCurrent();
  }

  /** 只保留最新的预览请求：同一时刻最多一个在途 render，新的 t 覆盖排队中的旧请求（2.3） */
  requestRender(t: number): void {
    this.pendingTime = t;
    if (!this.rendering) void this.drain();
  }

  /** 诊断与测试用 */
  /** 与 readPreview 一样仅用于端到端诊断，返回 Worker 实际命中情况。 */
  async previewCacheHit(t: number): Promise<boolean> {
    if (!this.host) throw new Error('preview not ready');
    return (await this.host.render(t, this.quality)).cached === true;
  }

  async readPreview(t: number): Promise<Uint8Array> {
    if (!this.host) throw new Error('preview engine not ready');
    return this.host.readPreview(t);
  }

  /** 预览画布的设备像素尺寸 */
  get pixelSize(): { width: number; height: number } | null {
    return this.viewport ? { width: this.viewport.pixelWidth, height: this.viewport.pixelHeight } : null;
  }

  /** 预览当前装载的是工程的第几版（projectStore.revision）；还没装载时为 -1 */
  get loadedProjectRevision(): number {
    return this.loadedRevision;
  }

  /** 装载或改参数成功了几次（诊断与测试用：拖动时预览实际更新了几次，T-ANIM-32） */
  private loads = 0;
  get loadCount(): number {
    return this.loads;
  }

  get workerGeneration(): number {
    return this.generation;
  }

  /** 实测预览帧率：播放时记下每一帧画完的时刻，取最近约 1 秒的滑动平均（状态栏用）；暂停时清空 */
  private frameTimes: number[] = [];
  private countFrame(): void {
    if (!useTransportStore.getState().playing) {
      if (this.frameTimes.length > 0) {
        this.frameTimes = [];
        usePreviewStore.getState().setMeasuredFps(null);
      }
      return;
    }
    const now = performance.now();
    this.frameTimes.push(now);
    while (this.frameTimes.length > 0 && now - this.frameTimes[0]! > 1000) this.frameTimes.shift();
    if (this.frameTimes.length >= 2) {
      const span = (now - this.frameTimes[0]!) / 1000;
      usePreviewStore.getState().setMeasuredFps(span > 0 ? (this.frameTimes.length - 1) / span : null);
    }
  }

  private async drain(): Promise<void> {
    this.rendering = true;
    try {
      while (this.pendingTime !== null) {
        const t = this.pendingTime;
        this.pendingTime = null;
        const host = this.host;
        if (!host || this.loadedRevision < 0) break;
        const revision = this.loadedRevision;
        const view = this.loadedView;
        try {
          const stats = await host.render(t, this.quality);
          const { shaderIssue, installed } = stats;
          if (host === this.host && this.canvas) {
            this.renderedRevision = revision;
            this.renderedView = view;
            this.lastStats = stats;
            if (this.frameListeners.size && revision === useProjectStore.getState().revision) {
              for (const listener of this.frameListeners) listener(this.canvas);
            }
          }
          if (host === this.host && this.beforeFailure && usePreviewStore.getState().status.kind === 'error') usePreviewStore.getState().setStatus(this.beforeFailure);
          this.beforeFailure = null;
          if (installed) void this.reportMissing(host);
          if (installed && !useTransportStore.getState().playing) this.remeasure(host);
          if (host === this.host && this.loadedRevision === useProjectStore.getState().revision && !this.busy) {
            const prior = usePreviewStore.getState().shaderIssue;
            if (prior?.code !== shaderIssue?.code || prior?.detail !== shaderIssue?.detail) usePreviewStore.setState({ shaderIssue });
          }
          // 画失败时引擎可能已经放掉了包（独立渲染进程退出）。关掉再打开光影时重新给一份
          if (shaderIssue?.code === 'draw') this.hasShaderData = false;
          this.countFrame();
        } catch (error) {
          if (this.script.frameFailed(this.scriptPick, error, scriptCodeOf(useProjectStore.getState().template))) {
            useTransportStore.getState().setPlaying(false);
            break;
          }
          const { status } = usePreviewStore.getState();
          this.beforeFailure = status.kind === 'ready' ? status : this.beforeFailure;
          this.handleError(error);
          break;
        }
      }
    } finally {
      this.rendering = false;
    }
  }

  /** 建新的画布和 Worker（首次，或看门狗终止之后） */
  private recreate(): Promise<void> {
    const run = async () => {
      this.host?.dispose();
      this.host = null;
      this.loadedRevision = -1;
      this.loadingRevision = -1;
      this.loadedStructure = -1;
      this.hasLoaded = false;
      this.scriptPick = null;
      this.appliedSize = '';
      const generation = ++this.generation;
      usePreviewStore.getState().setGeneration(generation);

      const canvas = this.makeCanvas();
      this.canvas = canvas;
      this.renderedRevision = -1;
      this.container?.replaceChildren(canvas);
      this.styleCanvas();

      try {
        const host = await this.createHost(canvas, this.resolveResource);
        if (generation !== this.generation) {
          host.dispose();
          return;
        }
        this.host = host;
      } catch (error) {
        usePreviewStore.getState().setStatus({ kind: 'crashed', message: message(error) });
        return;
      }
      await this.applyViewport();
      if (!this.holdLoad) await this.loadCurrent();
    };
    previewActivity.begin();
    const p = run().finally(() => {
      previewActivity.end();
      if (this.creating === p) this.creating = null;
    });
    this.creating = p;
    return p;
  }

  private makeCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.dataset.testid = 'preview-canvas';
    canvas.className = 'block';
    return canvas;
  }

  /** 建一个预览 Worker。它死掉时，只有它还是当前的 Worker 才重建（备用 Worker 死了由热重载自己处理） */
  private async createHost(canvas: HTMLCanvasElement, resolveResource: EngineHostOptions['resolveResource']): Promise<EngineHost> {
    let created: EngineHost | null = null;
    created = await EngineHost.create({
      mode: 'preview',
      canvas,
      resolveResource,
      strictDeterminism: import.meta.env.DEV,
      timeouts: this.timeouts,
      log: (level, msg) => {
        (level === 'error' ? console.error : console.warn)(`[engine] ${msg}`);
      },
      onDead: (error) => {
        if (created !== null && created === this.host) this.onDead(error);
      },
    });
    return created;
  }

  /**
   * 热重载（H9）：在备用 Worker 里装载 source（参数用 params）并试渲当前时刻，每一步都受看门狗约束。
   * 成功时返回 commit：把备用 Worker 和它的画布换上去、销毁旧的，并在中间同步调用 apply() 改工程；
   * 失败时备用 Worker 已销毁，旧 Worker 和画面不动。error 是原样的错误（诊断由调用方取）。
   */
  async trySwap(source: TemplateSource, params: ParamValues): Promise<SwapTrial> {
    const { output, shader } = useProjectStore.getState();
    const stamp = loadStamp(source.assets);
    const time = useTransportStore.getState().time;
    const vp = this.viewport;
    const canvas = this.makeCanvas();
    let promoted = false;
    // 换上去之前从 source 读模板自带的图片；换上去之后和主 Worker 一样跟着 this.assets 走
    const resolver = createResolver(() => (promoted ? this.assets : source.assets));
    let standby: EngineHost | null = null;
    let result: LoadResult;
    previewActivity.begin();
    try {
      standby = await this.createHost(canvas, resolver);
      if (vp) await standby.resize(vp.pixelWidth, vp.pixelHeight);
      result = await standby.load({ cachePreview: !!source.animation, manifest: source.manifest, code: source.code, params, ...scriptForRender(source), output, resourceStamp: stamp, shader: await loadShader(shader) });
      result.shaderIssue = (await standby.render(time, this.quality)).shaderIssue;
    } catch (error) {
      standby?.dispose();
      return { ok: false, error };
    } finally {
      previewActivity.end();
    }
    const host = standby;
    return {
      ok: true,
      result,
      discard: () => host.dispose(),
      commit: (apply) => {
        const old = this.host;
        promoted = true;
        this.host = host;
        this.canvas = canvas;
        this.renderedRevision = -1;
        this.container?.replaceChildren(canvas);
        this.styleCanvas();
        this.appliedSize = vp ? `${vp.pixelWidth}x${vp.pixelHeight}` : '';
        // 看门狗之后正在重建的空闲 Worker 随之作废（recreate 按 generation 判断）
        usePreviewStore.getState().setGeneration(++this.generation);
        this.holdLoad = false;
        this.assets = source.assets;
        old?.dispose();
        apply();
        const s = useProjectStore.getState();
        this.loadingRevision = -1;
        this.loadedStamp = stamp;
        this.loadedParams = params;
        this.loadedShader = shader;
        this.hasShaderData = !!shader?.enabled && result.shaderIssue?.code !== 'missing';
        usePreviewStore.setState({ shaderIssue: result.shaderIssue });
        this.loadedStructure = s.structureRevision;
        // 输出在试载期间变了：整体重新装载；只是参数变了：结构已经对上，参数走 setParams 再推一次
        this.hasLoaded = output === s.output && shader === s.shader;
        this.loadedRevision = this.hasLoaded && sameParams(s.params, params) ? s.revision : -1;
        useTransportStore.getState().setTimeline(result.duration, result.cutTime);
        usePreviewStore.getState().setAudioCues(result.audioCues);
        usePreviewStore.getState().setStatus({ kind: 'ready', warnings: result.warnings });
        this.reportStructureLimits(result.warnings);
        if (this.loadedRevision !== s.revision) this.reload();
        this.requestRender(useTransportStore.getState().time);
      },
    };
  }

  private onDead(error: EngineUnresponsiveError | EngineCrashedError): void {
    console.error(`[preview] ${renderFailureOf(error).reason}: ${renderFailureOf(error).detail}`);
    this.host = null;
    if (error instanceof EngineUnresponsiveError && this.script.hung(this.scriptPick, 'the script did not finish in time')) {
      // 是脚本卡住的：新的 Worker 用上一份能跑的接着画
      usePreviewStore.getState().setStatus({ kind: 'loading' });
    } else if (error instanceof EngineUnresponsiveError) {
      this.holdLoad = true;
      usePreviewStore.getState().setStatus({ kind: 'unresponsive', operation: error.operation });
    } else {
      usePreviewStore.getState().setStatus({ kind: 'crashed', message: error.message });
    }
    useTransportStore.getState().setPlaying(false);
    // 重建一个空闲的 Worker（不装载刚才那个模板）
    void this.recreate();
  }

  private styleCanvas(): void {
    if (!this.canvas || !this.viewport) return;
    this.canvas.style.width = `${this.viewport.cssWidth}px`;
    this.canvas.style.height = `${this.viewport.cssHeight}px`;
  }

  private async applyViewport(): Promise<void> {
    this.styleCanvas();
    const host = this.host;
    const vp = this.viewport;
    if (!host || !vp) return;
    const key = `${vp.pixelWidth}x${vp.pixelHeight}`;
    if (key === this.appliedSize) return;
    this.appliedSize = key;
    try {
      await host.resize(vp.pixelWidth, vp.pixelHeight);
      this.requestRender(useTransportStore.getState().time);
    } catch (error) {
      this.handleError(error);
    }
  }

  private async loadCurrent(): Promise<void> {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    previewActivity.begin();
    try {
      await this.loadOnce();
    } finally {
      previewActivity.end();
      this.busy = false;
      if (this.again) {
        this.again = false;
        void this.loadCurrent();
      }
    }
  }

  private async loadOnce(): Promise<void> {
    const host = this.host;
    if (!host) return;
    const { template, params, output, shader, revision, structureRevision } = useProjectStore.getState();
    // 模板列表还没取到：等 projectStore 里有了模板再装
    if (!template) return;
    const stamp = loadStamp(template.assets);
    const view = this.viewSeq;
    if ((revision === this.loadingRevision && stamp === this.loadingStamp && view === this.loadingView) || (revision === this.loadedRevision && stamp === this.loadedStamp && view === this.loadedView)) return;
    this.loadingRevision = revision;
    this.loadingView = view;
    this.loadingStamp = stamp;
    // 只改了参数（模板、输出、资源栈都没变，上一次装载成功）：setParams，不重新装载代码，也不进入“装载中”
    const paramsOnly = this.hasLoaded && structureRevision === this.loadedStructure && stamp === this.loadedStamp && usePreviewStore.getState().status.kind === 'ready';
    if (!paramsOnly) usePreviewStore.getState().setStatus({ kind: 'loading' });
    this.assets = template.assets;
    const pick = template.animation ? this.script.pick(template, this.view(params)) : { params: this.view(params), module: null, code: null };
    const swapped = pick.module !== this.scriptPick?.module;
    this.scriptPick = pick;
    let result: LoadResult | undefined;
    let shaderIssue = usePreviewStore.getState().shaderIssue;
    let hasShaderData = this.hasShaderData;
    try {
      if (paramsOnly) {
        if (shader !== this.loadedShader) {
          const next = shader ?? { packId: '', name: '', enabled: false, options: {} };
          // 从未装载过的停用包首次启用才补发源码。其他场景变更只传设定。
          const data = next.enabled && !hasShaderData && !this.loadedShader?.enabled ? await readShader(next.packId) : undefined;
          shaderIssue = await host.setShader(next, data);
          if (data !== undefined) hasShaderData = !!data;
        }
        if (params !== this.loadedParams || view !== this.loadedView) result = await host.setParams(pick.params, swapped ? pick.module : undefined);
      } else {
        const input = await loadShader(shader);
        hasShaderData = !!input?.data;
        result = await host.load({ cachePreview: !!template.animation, manifest: template.manifest, code: template.code, params: pick.params, ...(pick.module !== null && { script: pick.module }), output, resourceStamp: stamp, shader: input });
      }
    } catch (error) {
      // 装载期间这个 Worker 已经被换掉（热重载）：它的失败与当前状态无关
      if (host !== this.host) return;
      this.loadedRevision = -1;
      if (this.script.loadFailed(pick, error)) {
        // 脚本写错了：换上一份能跑的再装，画面不闪、不出错误卡片
        this.loadedParams = undefined;
        this.scriptPick = null;
        this.again = true;
        return;
      }
      this.loadedStructure = -1;
      this.hasLoaded = false;
      this.handleError(error);
      return;
    } finally {
      if (this.loadingRevision === revision) this.loadingRevision = -1;
    }
    if (host !== this.host) return;
    if (result) this.loads++;
    if (result && template.animation) this.script.worked(pick, pick.module === null ? null : await host.scriptReport().catch(() => null));
    if (host !== this.host) return;
    this.loadedParams = params;
    this.loadedShader = shader;
    this.hasShaderData = hasShaderData;
    usePreviewStore.setState({ shaderIssue: result ? result.shaderIssue : shaderIssue });
    this.hasLoaded = true;
    this.loadedRevision = revision;
    this.loadedView = view;
    this.loadedStructure = structureRevision;
    this.loadedStamp = stamp;
    if (this.paintDirty || (this.paint && this.paintHost !== host)) this.setPaint(this.paint);
    // 装载期间工程又变了：再来一次（这一次的结果照样画出来）
    if (revision !== useProjectStore.getState().revision || view !== this.viewSeq) this.again = true;
    // 装载期间资源栈又变了：再装一次
    if (stamp !== loadStamp(useProjectStore.getState().template?.assets ?? null)) queueMicrotask(() => this.reload());
    if (result) {
      useTransportStore.getState().setTimeline(result.duration, result.cutTime);
      usePreviewStore.getState().setAudioCues(result.audioCues);
      usePreviewStore.getState().setStatus({ kind: 'ready', warnings: result.warnings });
      this.reportStructureLimits(result.warnings);
    }
    if (result && template.animation) void this.measureContent(host, template.animation.doc, stamp);
    this.requestRender(useTransportStore.getState().time);
  }

  /** 已经说过不在库里的素材，同一个只说一次 */
  private readonly told = new Set<string>();
  /** 画到的图层用的模型、结构不在库里：画面里没有它，要说出来 */
  private async reportMissing(host: EngineHost): Promise<void> {
    const warnings = await host.warnings().catch(() => []);
    const doc = useProjectStore.getState().template?.animation?.doc;
    if (host !== this.host || !doc || warnings.length === 0) return;
    const { status, setStatus } = usePreviewStore.getState();
    if (status.kind === 'ready') setStatus({ kind: 'ready', warnings: [...status.warnings, ...warnings].slice(0, 50) });
    const fresh = missingAssetsOf(warnings).filter(({ id }) => !this.told.has(id));
    for (const { id } of fresh) this.told.add(id);
    const names = fresh.flatMap((asset) => layersUsing(doc, asset).map((l) => l.name));
    this.reportStructureLimits(warnings, doc, names);
  }

  /** 模板在 setup 时报告，动画则在预览画到该图层时报告。 */
  private reportStructureLimits(warnings: readonly string[], doc?: AnimationDoc, names: string[] = []): void {
    const issues = budgetWarnings(warnings, doc).filter((issue) => {
      const key = `budget:${issue.structure}:${issue.layerId}:${issue.kind}`;
      if (this.told.has(key)) return false;
      this.told.add(key);
      return true;
    });
    if (!names.length && !issues.length) return;
    const shown = names.slice(0, 3).join(i18next.t('templates.listSeparator'));
    const message = names.length ? i18next.t('preview.missingAssets', { count: names.length, names: names.length > 3 ? `${shown}…` : shown }) : '';
    notify('error', [message, ...issues.slice(0, 2).map(structureIssueText)].filter(Boolean).join(' '));
  }

  /** 又装好了一些图层：它们的大小现在才量得到 */
  private remeasure(host: EngineHost): void {
    const { template } = useProjectStore.getState();
    if (!template?.animation || !this.hasLoaded) return;
    this.measured = null;
    void this.measureContent(host, template.animation.doc, this.loadedStamp);
  }

  /** 文字、结构、模型的内容变了才重新量；拖动位置这类改动不量 */
  private async measureContent(host: EngineHost, doc: AnimationDoc, stamp: string): Promise<void> {
    const layers = doc.layers.flatMap(({ props: _props, ...l }) => (l.type === 'text' || l.type === 'structure' || l.type === 'model' || l.type === 'template' ? [l] : []));
    // 代理模型只改变工作视图，工程版本不变。切回原件时也必须重新量，避免沿用占位盒。
    const key = JSON.stringify([stamp, this.loadedView, doc.params, layers, useProjectStore.getState().output]);
    if (this.measured?.host === host && this.measured.key === key) return;
    const mine = (this.measured = { host, key });
    const contentBounds = layers.length > 0 ? await host.contentBounds().catch(() => null) : {};
    if (this.measured !== mine) return;
    if (contentBounds) usePreviewStore.setState({ contentBounds });
    else this.measured = null;
  }

  private handleError(error: unknown): void {
    // 看门狗和崩溃由 onDead 处理
    if (error instanceof EngineUnresponsiveError || error instanceof EngineCrashedError) return;
    useTransportStore.getState().setPlaying(false);
    const { reason, detail } = renderFailureOf(error);
    const text = error instanceof TemplateCodeError ? `${error.problem}: ${error.message}` : detail;
    // 主进程把它写进日志
    console.error(`[preview] ${reason}: ${text}`);
    if (reason === 'device-lost') {
      // 这个 Worker 的显卡上下文已经没了，换一个新的，等用户点“重试”
      this.holdLoad = true;
      usePreviewStore.getState().setStatus({ kind: 'crashed', message: text, reason });
      void this.recreate();
      return;
    }
    const issues = loadIssuesOf(error);
    usePreviewStore.getState().setStatus({ kind: 'error', message: text, ...(issues && { issues }), ...(reason !== 'template' && { reason }) });
  }
}

function sameParams(a: ParamValues, b: ParamValues): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

export type SwapTrial = { ok: true; result: LoadResult; commit(apply: () => void): void; discard(): void } | { ok: false; error: unknown };

export const previewEngine = new PreviewEngine();
