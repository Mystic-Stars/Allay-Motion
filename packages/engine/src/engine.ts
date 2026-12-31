// 引擎本体（docs/02-engine.md）。运行在 Dedicated Worker 里；宿主经 Comlink 调用（2.3）。
// 不依赖 DOM、React、Electron、Node，只用 Worker 里可用的 Web API。
import * as THREE from 'three';
import {
  type ContentBounds,
  type LivePaint,
  LivePaintSchema,
  type PaintHits,
  type PaintPick,
  PaintPickSchema,
  type Rig,
  type RigRequest,
  RigRequestSchema,
  type PaintAt,
  PaintAtSchema,
  type PaintSource,
  type TextureSwaps,
  FrameQualitySchema,
  CameraCutsSchema,
  shaderSettingsSchema,
  shaderPackDataSchema,
  sameShaderProgram,
  type ShaderSettings,
  type ShaderPackData,
  type ShaderProgram,
  type ShaderIssue,
  clipDiagnosticMessage,
  LoadRequestSchema,
  ScriptModuleSchema,
  ScriptReportSchema,
  ScriptSamplesSchema,
  ScriptSampleTimesSchema,
  type ScriptReport,
  type ScriptSamples,
  OpaqueSchema,
  ParamValuesSchema,
  ResizeSchema,
  ThumbRequestSchema,
  EngineModeSchema,
  type AudioCue,
  AudioClipTimingSchema,
  type EngineMode,
  type FrameQuality,
  type FrameStats,
  type LoadRequest,
  type LoadResult,
  type Opaque,
  type ParamValues,
  type EntityOptions,
  type PlayerOptions,
  type PlayerSkin,
  type ResourceKind,
  type ResourcePayload,
  type RgbaImage,
  type SetupContext,
  type StageInfo,
  type TemplateInstance,
  type TemplateModule,
  type ThumbRequest,
  MAX_DURATION_SECONDS,
  sanitizeParams,
  seedOf,
  type TemplateManifest,
  type TemplateDiagnostic,
} from '@allay/template-sdk';
import { pickSoundVariant } from '@allay/assets';
import { blockParticle, createBlockHandle } from './blocks';
import { bakedBlockObject } from './block-object';
import { contentBounds } from './content-bounds';
import { useStableOrder } from './draw-order';
import { PaintSession } from './paint';
import { createEntityHandle } from './entity';
import { createHeadItemObject, createHeldItemObject } from './held-item-object';
import { createPlayerHandle } from './player-model';
import { createModelHandle } from './model-object';
import { createStructureBuilder, createStructureHandle } from './structures';
import { describeThrown, diagnosticFromError, locateInStack } from './diagnostics';
import { ease, math, segment } from './ease';
import { frameTime, subframeTimes } from './frames';
import { DeterminismGuard, DeterminismViolation } from './harden';
import { createNoise2D, type Noise2D } from './noise';
import { createItemHandle } from './items';
import { LayerModules, LayerTemplateScope } from './layer-templates';
import { FramePipeline } from './pipeline';
import { drawFlatEffect } from './render-pass';
import { SceneControls } from './shaders/scene';
import { createRng } from './random';
import { AssetError, dressed, EngineResources, textureAnimation } from './resources';
import { createSprite } from './sprite';
import { VideoTextures } from './video';
import { computeStage, createDefaultCamera, createStageCamera } from './stage';
import { FontRegistry, fontFamiliesIn } from './fonts';
import { buildThumbScene } from './thumbnail';
import { COMPOSITION_LIMITS, CompositionError, Compositor } from './compositor';
import { LinearMean } from './path-trace/mean';
import { FrameSky, SourceReader, TraceError, type TraceSource, TraceSession, type OpenTracer, type PathTracer, type TraceFailure, type TraceProgress } from './path-trace/session';
import { SUPERSAMPLE } from './pipeline';
import { patchVertexColorAlpha } from './vertex-color';
import { waitForWebGL2 } from './webgl-ready';

/** 宿主实现的回调，经 Comlink.proxy 传入（2.3） */
export interface HostCallbacks {
  resolveResource(kind: ResourceKind, id: string): Promise<ResourcePayload | null>;
  /** 只有支持本机视频且返回视频元信息的宿主实现。每帧返回一份可转移的独立缓冲。 */
  videoFrame?(id: string, index: number, edge: number): Promise<RgbaImage>;
  log(level: 'debug' | 'warn' | 'error', message: string): void;
  /** 接到独立的 OpenGL 渲染进程，给 WebGL2 画不了的光影包用。没有这个能力的宿主不提供；打不开时抛出原因 */
  openShaderPort?(program: ShaderProgram): Promise<MessagePort>;
  /** 第 revision 次光影设定第一次真正画出世界物体。revision 是到那时为止收到的 load() 与 setShader() 次数 */
  onShaderDrawn?(revision: number): void;
}

export interface InitOptions {
  /** 预览模式：主线程用 transferControlToOffscreen() 交来的画布 */
  canvas?: OffscreenCanvas;
  mode: EngineMode;
  /** 开发构建：update(t) 期间拦截 Math.random、Date.now、performance.now（2.4） */
  strictDeterminism?: boolean;
  /** 宿主提供 openShaderPort。跨线程的回调是代理，看不出有没有这个方法，所以单独说明 */
  shaderPort?: boolean;
  /** 仅杂务引擎可将预编译放到首帧前，编译警告由 warnings() 取得。 */
  compileOnFirstFrame?: boolean;
}

export interface TraceRequest {
  /** 每像素采样数；有运动模糊时是每个子帧的 */
  samples: number;
  /** 子帧数和快门角；不给时没有运动模糊 */
  quality?: FrameQuality;
  /** 降噪网络的权重（rt_hdr_alb_nrm.tza）；Worker 里不能联网，由宿主读好交来 */
  weights: ArrayBuffer;
}
export const TRACE_MAX_SAMPLES = 4096;
/** 画不了的原因是给用户看的，不当成异常 */
export type TracedFrame = { ok: true; pixels: ArrayBuffer } | { ok: false; reason: TraceFailure; message: string };

/** 引擎对外的接口（2.3） */
export interface EngineApi {
  init(opts: InitOptions, host: HostCallbacks): Promise<void>;
  load(req: LoadRequest): Promise<LoadResult>;
  setParams(params: ParamValues, script?: string | null): Promise<LoadResult>;
  /** 动画脚本现在控制着什么（TemplateInstance.script）；没有脚本时是 null */
  scriptReport(): Promise<ScriptReport | null>;
  /** 脚本在这几个时刻写出的值（转成关键帧）；没有脚本时是 null */
  scriptSamples(times: number[]): Promise<ScriptSamples | null>;
  resize(width: number, height: number): Promise<void>;
  render(t: number, quality?: FrameQuality): Promise<FrameStats>;
  renderFrame(index: number, quality: FrameQuality, opaque?: Opaque): Promise<ArrayBuffer>;
  /** 方块、物品的缩略图（03-assets.md 3.10）；杂务和导出引擎可用 */
  renderThumbnail(req: ThumbRequest): Promise<ImageBitmap>;
  /** 诊断与测试用：按 t 按默认预览画质画一帧，并读回 canvas 上的像素（预乘 alpha，第一行是顶部） */
  readPreview(t: number): Promise<ArrayBuffer>;
  /**
   * 确定性自检（2.4）：渲染 probe 帧，再依次渲染 others，再渲染一次 probe，逐字节比较。
   * 一致时返回 null，不一致时返回 determinism 类诊断。杂务和导出引擎可用；像素不出 Worker。
   */
  checkDeterminism(probe: number, others: number[], quality: FrameQuality): Promise<TemplateDiagnostic | null>;
  /** 模板标出的内容各有多大（TemplateInstance.content）；没装载、模板没提供时是空的。给了 times 时先把这些时刻要用的装好 */
  contentBounds(times?: readonly number[]): Promise<ContentBounds>;
  /** 在画面上画贴图（paint.ts，docs/model-editor.md 1）；预览专用。这个图层现在用的贴图，没有能画的时是空的 */
  paintSource(layer: string, at?: PaintAt): Promise<PaintSource>;
  /** 临时换上编辑中的贴图；null 换回原来的 */
  setPaint(paint: LivePaint | null): Promise<void>;
  /** 画面上的点落在贴图的哪些像素上 */
  pickPaint(pick: PaintPick): Promise<PaintHits>;
  rig(request: RigRequest): Promise<Rig>;
  dispose(): void;
}

/**
 * 模板的问题（装载、setup、update）。diagnostic 是结构化的诊断（H5），
 * 经 Worker 入口的 Comlink 错误序列化带给宿主；message 保留原来的文字，旧的调用方照常显示。
 */
export class TemplateError extends Error {
  constructor(
    message: string,
    readonly diagnostic: TemplateDiagnostic,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'TemplateError';
  }
}

/** 由诊断生成错误；message 沿用原来的写法（前缀 + 抛出的内容） */
function templateError(prefix: string, diagnostic: TemplateDiagnostic, cause: unknown): TemplateError {
  return new TemplateError(`${prefix}: ${diagnostic.message}`, diagnostic, { cause });
}

/** 画面没能画完整 */
function renderFailure(code: 'asset-failed' | 'out-of-memory' | 'device-lost', message: string, t?: number, cause?: unknown): TemplateError {
  return new TemplateError(message, { kind: 'render', severity: 'error', code, message: clipDiagnosticMessage(message), ...(t !== undefined && { t }) }, { cause });
}

/** 清掉积着的 WebGL 错误；里面有显存不足时为 true */
function drainErrors(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  let full = false;
  for (let i = 0; i < 32; i++) {
    const e = gl.getError();
    if (e === gl.NO_ERROR || e === gl.CONTEXT_LOST_WEBGL) break;
    full ||= e === gl.OUT_OF_MEMORY;
  }
  return full;
}

/** 契约不符（导出、返回值不对）：没有对应的源码位置 */
function contractError(kind: 'load' | 'setup', code: string, message: string): TemplateError {
  return new TemplateError(message, { kind, severity: 'error', code, message });
}

const DEFAULT_QUALITY: FrameQuality = { subframes: 1, shutterAngle: 180 };
const BLUR_PREVIEW: FrameQuality = { subframes: 4, shutterAngle: 180 };
const MAX_WARNINGS = 50;

interface LoadedScript {
  code: string;
  /** 同 Loaded.moduleUrl：认出脚本自己的栈帧 */
  url: string;
  main: (api: unknown) => unknown;
}

interface Loaded {
  layerModules?: LayerModules;
  script: LoadedScript | null;
  module: TemplateModule;
  /** 装载时用的 Blob URL（已撤销），用来在调用栈里认出模板自己的栈帧 */
  moduleUrl: string;
  code: string;
  manifest: TemplateManifest;
  locale: string;
  output: LoadRequest['output'];
  cachePreview: boolean;
  shader: LoadRequest['shader'];
  stage: StageInfo;
  params: ParamValues;
}

interface Active {
  layerTemplates?: LayerTemplateScope;
  /** 未绑定时沿用宿主画质。 */
  motionBlur: boolean | undefined;
  controls: SceneControls;
  instance: TemplateInstance;
  scene: THREE.Scene;
  /** 这次 setup 自己建的贴图（文字），实例销毁时释放 */
  owned: THREE.Texture[];
  videos: VideoTextures;
  /** 随 t 变的文字（乱码字）：每个子帧在 update(t) 之前调用 */
  tickers: ((t: number) => void)[];
  /** setup 之后模板还可能经 setCamera 换相机：渲染时取最新的 */
  camera(): THREE.Camera;
  duration: number;
  cutTime: number | null;
  cameraCuts: readonly number[] | undefined;
  /** 离屏合成（ctx.compositions，2.12）：每个子帧在 update(t) 之后画；实例销毁时释放 */
  compositor?: Compositor;
  /** setup 之后才出现的警告（用到才装的内容缺素材），等 warnings() 取走 */
  warnings: string[];
  /** 仅模板库封面使用。切换实例时随场景一起丢弃。 */
  pendingCompile?: (message: string) => void;
  /** 有内容刚装好，还没在 FrameStats 里报告 */
  installed: boolean;
  /** 已经提前看过的时刻（LOOK_AHEAD_STEP 的倍数） */
  seen: Set<number>;
}

/** 这个时刻要画的内容还没装好（TemplateInstance.pending）：等 ready 兑现后重画 */
class NotReady extends Error {
  constructor(readonly ready: Promise<void>) {
    super('this frame is not ready');
  }
}

/** 预览停下来的时候，提前装好接下来这么多秒要用的内容 */
const LOOK_AHEAD_SECONDS = 4;
const LOOK_AHEAD_STEP = 0.5;

/** sRGB 编码的 #RRGGBB → 线性 RGB */
function hexToLinear(hex: string): [number, number, number] {
  const c = new THREE.Color().setStyle(hex, THREE.SRGBColorSpace);
  return [c.r, c.g, c.b];
}

/**
 * 把模板源码当作 ESM 装载（2.4）：Blob URL + 动态 import。
 * 语法错误在宿主交来之前已经用解析器预检过（带位置）；动态 import 报的 SyntaxError 拿不到可用位置，不带。
 */
async function importScript(code: string): Promise<LoadedScript> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    const { default: main } = (await import(/* @vite-ignore */ url)) as { default?: unknown };
    if (typeof main !== 'function') throw new Error('the script module must default-export a function');
    return { code, url, main: main as LoadedScript['main'] };
  } catch (error) {
    throw templateError('the script failed to load', diagnosticFromError('load', 'script-failed', error, url), error);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 出错的地方在脚本里：诊断的行列是脚本模块里的，错误码以 script- 开头，宿主据此换算回用户的原文 */
function scriptDiagnostic(kind: 'setup' | 'update', error: unknown, loaded: Loaded, t?: number): TemplateDiagnostic | null {
  const url = loaded.script?.url ?? null;
  if (!(error instanceof Error) || locateInStack(error.stack, url) === null) return null;
  return diagnosticFromError(kind, 'script-failed', error, url, t === undefined ? {} : { t });
}

async function importTemplate(code: string): Promise<{ module: TemplateModule; moduleUrl: string }> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  let mod: unknown;
  try {
    mod = await import(/* @vite-ignore */ url);
  } catch (error) {
    const diagnostic: TemplateDiagnostic =
      error instanceof SyntaxError
        ? { kind: 'compile', severity: 'error', code: 'syntax-error', message: describeThrown(error) }
        : diagnosticFromError('load', 'evaluate-failed', error, url);
    throw templateError('template failed to load', diagnostic, error);
  } finally {
    URL.revokeObjectURL(url);
  }
  const def = (mod as { default?: unknown }).default;
  if (!def || typeof (def as { setup?: unknown }).setup !== 'function') {
    throw contractError('load', 'bad-export', 'template must default-export an object with a setup(ctx) function');
  }
  return { module: def as TemplateModule, moduleUrl: url };
}

function validateInstance(value: unknown): Active['instance'] {
  const bad = (message: string) => contractError('setup', 'bad-instance', message);
  if (!value || typeof value !== 'object') throw bad('setup() must return an object');
  const inst = value as Partial<TemplateInstance>;
  if (typeof inst.update !== 'function') throw bad('instance.update must be a function');
  if (typeof inst.duration !== 'number' || !Number.isFinite(inst.duration) || inst.duration < 0.1 || inst.duration > MAX_DURATION_SECONDS) {
    throw bad(`instance.duration must be between 0.1 and ${MAX_DURATION_SECONDS} seconds, got ${String(inst.duration)}`);
  }
  const cut = inst.cutTime;
  if (cut !== undefined && cut !== null && (typeof cut !== 'number' || !Number.isFinite(cut) || cut < 0 || cut > inst.duration)) {
    throw bad(`instance.cutTime must be within [0, duration], got ${String(cut)}`);
  }
  if (inst.content !== undefined && typeof inst.content !== 'function') throw bad('instance.content must be a function');
  if (inst.sameShot !== undefined && typeof inst.sameShot !== 'function') throw bad('instance.sameShot must be a function');
  if (inst.script !== undefined && typeof inst.script !== 'function') throw bad('instance.script must be a function');
  if (inst.pending !== undefined && typeof inst.pending !== 'function') throw bad('instance.pending must be a function');
  if (inst.dispose !== undefined && typeof inst.dispose !== 'function') throw bad('instance.dispose must be a function');
  return inst as TemplateInstance;
}

/** manifest 有参数定义时按定义清洗；派生模板交来的是生效 manifest（4.7），也带参数定义 */
function cleanParams(manifest: TemplateManifest, params: ParamValues, locale: string): ParamValues {
  return manifest.params ? sanitizeParams(manifest.params, params, { locale }) : params;
}

/** 释放场景里模板创建的几何体和材质。贴图属于引擎的缓存，不在这里释放 */
function disposeScene(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    const mesh = obj as Partial<THREE.Mesh>;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) for (const m of material) m.dispose();
    else material?.dispose();
  });
  scene.clear();
}

export class Engine implements EngineApi {
  private tracer: Promise<PathTracer> | null = null;
  private mode: EngineMode = 'preview';
  private compileOnFirstFrame = false;
  private host: HostCallbacks | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private pipeline: FramePipeline | null = null;
  private guard = new DeterminismGuard(false);

  private loaded: Loaded | null = null;
  private active: Active | null = null;
  private resources: EngineResources | null = null;
  private readonly times: number[] = [];
  private readonly paint = new PaintSession();
  /** 正在等独立进程画光影的一帧。期间不能换模板、改尺寸或画别的 */
  private drawing: Promise<unknown> | null = null;
  /** 正在提前装后面的内容；预览最近一次画的是哪一刻 */
  private looking = false;
  private turn = 0;
  /** 收到过几次 load() / setShader()；在入口同步加一，和宿主发出的次数对得上 */
  private shaderCalls = 0;
  /** 已经生效的是第几次；reported 是已经告诉宿主画过的那一次 */
  private shaderRevision = 0;
  private shaderReported = 0;
  /** setup 期间预编译着色器时，编译失败记到这次装载的警告里 */
  private shaderWarn: ((message: string) => void) | null = null;

  /** loadTracer：按需装载路径追踪；不给时没有高质量渲染（官网） */
  constructor(private readonly loadTracer?: () => Promise<OpenTracer>) {}

  async init(opts: InitOptions, host: HostCallbacks): Promise<void> {
    if (this.renderer) throw new Error('engine already initialised');
    this.mode = EngineModeSchema.parse(opts.mode);
    this.compileOnFirstFrame = this.mode === 'utility' && opts.compileOnFirstFrame === true;
    this.host = host;
    this.resources = new EngineResources(
      (kind, id) => host.resolveResource(kind, id),
      (level, message) => host.log(level, message),
    );
    this.guard = new DeterminismGuard(opts.strictDeterminism === true);
    THREE.ColorManagement.enabled = true;
    patchVertexColorAlpha();

    let canvas: OffscreenCanvas;
    if (this.mode === 'preview') {
      if (!(opts.canvas instanceof OffscreenCanvas)) throw new Error('preview mode needs an OffscreenCanvas');
      canvas = opts.canvas;
    } else {
      // 导出和杂务只渲染到离屏目标，默认帧缓冲用不到
      canvas = new OffscreenCanvas(1, 1);
    }
    // GPU 进程正在重启时先等它回来；仍然没有就照常往下走，由 Three 报出原来的错误
    if (!(await waitForWebGL2())) host.log('error', 'WebGL2 is not available');
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    useStableOrder(renderer);
    // 着色器编译、链接失败：Three 默认只打到控制台，画面就是空的。改成记一条模板警告（装载时预编译能抓到的进
    // LoadResult.warnings，之后渲染时才出现的经 host.log 报出），见 docs/decisions.md M6b
    renderer.debug.onShaderError = (glc, _program, vertexShader, fragmentShader) => {
      const log = (s: WebGLShader) => (glc.getShaderParameter(s, glc.COMPILE_STATUS) ? '' : (glc.getShaderInfoLog(s) ?? '').trim());
      const detail = [log(fragmentShader) && `fragment: ${log(fragmentShader)}`, log(vertexShader) && `vertex: ${log(vertexShader)}`].filter(Boolean).join(' | ');
      const message = `shader failed to compile${detail ? `: ${detail}` : ' or link'}`.replace(/\s+/g, ' ').slice(0, 480);
      if (this.shaderWarn) this.shaderWarn(message);
      else this.host?.log('warn', `template ${message}`);
    };
    const gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext)) throw new Error('WebGL2 is required');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('half-float render targets are not supported');
    }
    this.renderer = renderer;
    this.pipeline = new FramePipeline(renderer, Math.max(1, canvas.width), Math.max(1, canvas.height), this.mode !== 'preview');
    if (host.openShaderPort && opts.shaderPort) this.pipeline.world.openPort = (program) => host.openShaderPort!(program);
  }

  async load(req: LoadRequest): Promise<LoadResult> {
    const revision = ++this.shaderCalls;
    const parsed = LoadRequestSchema.parse(req);
    this.requireInit();
    await this.idle();
    this.resources!.setStamp(parsed.resourceStamp);
    const { module, moduleUrl } =
      this.loaded && this.loaded.code === parsed.code ? { module: this.loaded.module, moduleUrl: this.loaded.moduleUrl } : await importTemplate(parsed.code);
    const script = !parsed.script ? null : this.loaded?.script?.code === parsed.script ? this.loaded.script : await importScript(parsed.script);
    const stage = computeStage(parsed.output);
    const locale = parsed.locale ?? 'en';
    // 参数经 template-sdk 的校验函数清洗（4.4）：缺的补默认值，多的丢弃，类型不对的回到默认值，越界的钳制
    const params = cleanParams(parsed.manifest, parsed.params, locale);
    this.loaded = { module, moduleUrl, script, code: parsed.code, manifest: parsed.manifest, locale, output: parsed.output, stage, params, cachePreview: parsed.cachePreview === true, shader: parsed.shader };
    if (parsed.manifest.templateLayers?.length) this.loaded.layerModules = new LayerModules(parsed, importTemplate);
    if (this.mode !== 'preview') this.pipeline!.setSize(parsed.output.width, parsed.output.height);
    const result = await this.setup().catch((error: unknown) => { throw this.lost(undefined, error) ?? error; });
    this.shaderApplied(revision);
    return result;
  }

  /** 桌面预览专用。已链接的包只更新场景设定，首次从关闭切到开启时可补发包数据。 */
  async setShader(settings: ShaderSettings, data?: ShaderPackData | null): Promise<ShaderIssue | undefined> {
    const revision = ++this.shaderCalls;
    const next = shaderSettingsSchema.parse(settings);
    await this.idle();
    const loaded = this.loaded;
    if (this.mode !== 'preview' || !loaded || !sameShaderProgram(loaded.shader?.settings, next)) throw new Error('Shader program changed');
    // 缓存的预览帧是按旧的时间、灯光和开关画的
    this.pipeline!.clearPreviewFrames();
    loaded.shader ??= { settings: next, data: null };
    if (data !== undefined) {
      loaded.shader.data = shaderPackDataSchema.nullable().parse(data);
      loaded.shader.settings = next;
      await this.pipeline!.loadWorld(loaded.shader, loaded.output.fps, false);
    } else {
      loaded.shader.settings = next;
      this.pipeline!.world.update(next);
    }
    this.shaderApplied(revision);
    return this.pipeline!.world.issue;
  }

  private shaderApplied(revision: number) {
    this.shaderRevision = revision;
    for (const message of this.pipeline!.world.warnings) this.host?.log('warn', `shader ${message}`);
  }

  /** 光影第一次画出东西后告诉宿主：看门狗在那之前要给足编译时间 */
  private reportShader() {
    if (!this.pipeline!.world.drawn || this.shaderReported === this.shaderRevision) return;
    this.shaderReported = this.shaderRevision;
    this.host?.onShaderDrawn?.(this.shaderRevision);
  }

  /** 动画脚本现在控制着什么；没有脚本时是 null */
  scriptReport(): Promise<ScriptReport | null> {
    const report = this.active?.instance.script?.();
    return Promise.resolve(report ? ScriptReportSchema.parse(report) : null);
  }

  async scriptSamples(times: number[]): Promise<ScriptSamples | null> {
    const at = ScriptSampleTimesSchema.parse(times);
    await this.idle();
    try {
      const samples = this.active?.instance.scriptSamples?.(at);
      return samples ? ScriptSamplesSchema.parse(samples) : null;
    } catch (error) {
      const diagnostic = this.loaded && scriptDiagnostic('update', error, this.loaded);
      throw diagnostic ? templateError('the script failed', diagnostic, error) : error;
    }
  }

  /** script 不写是沿用现在的脚本，null 是去掉 */
  async setParams(params: ParamValues, script?: string | null): Promise<LoadResult> {
    const parsed = ParamValuesSchema.parse(params);
    const code = ScriptModuleSchema.nullish().parse(script);
    await this.idle();
    if (!this.loaded) throw new Error('no template loaded');
    // 先装好新的脚本再动旧的：装不上时现在的画面还在
    const next = code === undefined ? this.loaded.script : code === null ? null : code === this.loaded.script?.code ? this.loaded.script : await importScript(code);
    this.loaded = { ...this.loaded, script: next, params: cleanParams(this.loaded.manifest, parsed, this.loaded.locale) };
    return this.setup(this.active !== null);
  }

  private paintScenes(): THREE.Scene[] {
    const active = this.active;
    return active ? [active.scene, ...(active.compositor?.surfaces().map((s) => s.scene) ?? [])] : [];
  }

  async paintSource(layer: string, at?: PaintAt): Promise<PaintSource> {
    if (!at) return this.paint.source(this.paintScenes(), layer);
    const { t, point } = PaintAtSchema.parse(at);
    if (this.drawing) await this.idle();
    const active = this.active;
    if (!active) return [];
    const tc = Math.min(active.duration, Math.max(0, t));
    await this.settle(active, tc);
    return this.paint.source(this.paintScenes(), layer, { root: active.scene, camera: active.camera(), surfaces: active.compositor?.surfaces() ?? [], point });
  }

  async setPaint(paint: LivePaint | null): Promise<void> {
    if (this.mode !== 'preview') throw new Error('setPaint() is only for the preview engine');
    if (this.drawing) await this.idle();
    this.paint.set(this.paintScenes(), LivePaintSchema.nullable().parse(paint));
    this.pipeline!.clearPreviewFrames();
  }

  /** 摆到 t 时刻、不画，好量画面上的位置 */
  private async poseAt(t: number) {
    if (this.drawing) await this.idle();
    const active = this.active;
    if (!active) return null;
    const tc = Math.min(active.duration, Math.max(0, t));
    await this.settle(active, tc);
    return active;
  }

  /** 摆到 t 时刻，这一刻要用的都装好 */
  private async settle(active: Active, t: number): Promise<void> {
    for (;;) {
      let ready: Promise<void> | null;
      try {
        this.guard.run(() => active.instance.update(t));
        ready = active.instance.pending?.() ?? null;
      } catch (error) {
        throw this.updateFailure(error, t);
      }
      if (!ready) return;
      await this.install(active, ready, t);
    }
  }

  /** 等内容装好。装不上就报错，不画缺东西的画面 */
  private async install(active: Active, ready: Promise<void>, t?: number): Promise<void> {
    try {
      await ready;
    } catch (error) {
      if (error instanceof TemplateError) throw error;
      throw renderFailure('asset-failed', `an asset could not be loaded: ${error instanceof Error ? error.message : String(error)}`, t, error);
    }
    if (this.active !== active) throw new Error('the animation was replaced while this frame was being prepared');
    active.installed = true;
    this.paint.apply(this.paintScenes());
  }

  /** 画一帧。遇到没装好的内容，等它装好再从头画这一帧 */
  private async whenReady<T>(active: Active, draw: () => T | Promise<T>): Promise<T> {
    for (;;) {
      try {
        return await draw();
      } catch (error) {
        if (!(error instanceof NotReady)) throw error;
        await this.install(active, error.ready);
      }
    }
  }

  /** 预览停下来时提前装好接下来几秒的内容，播放到那里就不用停下来等。装不上的不在这里报，画到那一刻再报 */
  private async lookAhead(t: number): Promise<void> {
    const active = this.active;
    if (!active?.instance.pending || this.looking) return;
    this.looking = true;
    try {
      const first = Math.floor(t / LOOK_AHEAD_STEP);
      for (let i = first; i <= first + LOOK_AHEAD_SECONDS / LOOK_AHEAD_STEP; i++) {
        const at = i * LOOK_AHEAD_STEP;
        if (active.seen.has(i) || at > active.duration) continue;
        // 让排着的调用先走
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (this.active !== active || this.drawing || this.turn !== t) return;
        this.guard.run(() => active.instance.update(at));
        const ready = active.instance.pending();
        if (ready) await this.install(active, ready, at);
        active.seen.add(i);
      }
    } catch {
      // 见上
    } finally {
      this.looking = false;
    }
  }

  async rig(request: RigRequest): Promise<Rig> {
    const r = RigRequestSchema.parse(request);
    const active = await this.poseAt(r.t);
    return active ? this.paint.rig(active.scene, active.camera(), active.compositor?.surfaces() ?? [], r) : { bones: [], hit: null };
  }

  async pickPaint(pick: PaintPick): Promise<PaintHits> {
    const { layer, t, points } = PaintPickSchema.parse(pick);
    const active = await this.poseAt(t);
    if (!active) return points.map(() => []);
    return this.paint.pick(active.scene, active.camera(), active.compositor?.surfaces() ?? [], layer, points);
  }

  /** 取走 setup 之后才出现的警告 */
  warnings(): string[] {
    return this.active?.warnings.splice(0) ?? [];
  }

  async contentBounds(times: readonly number[] = []): Promise<ContentBounds> {
    if (times.length > 64 || !times.every((t) => Number.isFinite(t))) throw new TypeError('invalid times');
    for (const t of times) await this.poseAt(t);
    const parts = this.active?.instance.content?.();
    return parts ? contentBounds(parts) : {};
  }

  async resize(width: number, height: number): Promise<void> {
    const [w, h] = ResizeSchema.parse([width, height]);
    if (this.mode !== 'preview') throw new Error('resize() is only for the preview engine');
    if (this.drawing) await this.idle();
    this.renderer!.setSize(w, h, false);
    this.pipeline!.setSize(w, h);
  }

  async render(t: number, quality: FrameQuality = this.active?.motionBlur ? BLUR_PREVIEW : DEFAULT_QUALITY): Promise<FrameStats> {
    const q = FrameQualitySchema.parse(quality);
    if (q.pass) throw new Error('render passes require renderFrame()');
    if (this.mode !== 'preview') throw new Error('render() is only for the preview engine');
    if (this.drawing) await this.idle();
    const start = performance.now();
    const active = this.active;
    if (!active) {
      this.renderer!.setRenderTarget(null);
      this.renderer!.clear(true, true, false);
      return { t, ms: performance.now() - start };
    }
    const tc = Math.min(active.duration, Math.max(0, Number.isFinite(t) ? t : 0));
    const loaded = this.loaded!;
    // 只缓存帧步进能到达的时刻，不把拖动中的任意秒数吸到整数帧。
    const frame = tc * loaded.output.fps;
    const cache = loaded.cachePreview && (Math.abs(frame - Math.round(frame)) < 1e-9 || tc === active.duration);
    const key = cache ? `${tc}/${q.subframes}/${q.shutterAngle}/${q.render ?? ''}` : undefined;
    const pipeline = this.pipeline!;
    const options = this.passOptions(active, tc, q);
    this.turn = tc;
    const cached = await this.exclusive(() => this.whenReady(active, () => (pipeline.world.remoted || options.prepare ? pipeline.renderToCanvasAsync(options, key) : pipeline.renderToCanvas(options, key))));
    if (this.renderer!.getContext().isContextLost()) throw renderFailure('device-lost', 'the graphics card stopped rendering', tc);
    if (!cached) this.reportShader();
    const { installed } = active;
    active.installed = false;
    void this.lookAhead(tc);
    return { t: tc, ...(installed && { installed }), ms: performance.now() - start, ...(loaded.cachePreview && { cached }), shaderIssue: pipeline.world.issue };
  }

  async renderFrame(index: number, quality: FrameQuality, opaque?: Opaque): Promise<ArrayBuffer> {
    const q = FrameQualitySchema.parse(quality);
    if (q.pass && opaque !== undefined) throw new Error('render passes require straight alpha');
    const o = opaque === undefined ? undefined : OpaqueSchema.parse(opaque);
    if (!Number.isInteger(index) || index < 0) throw new Error('frame index must be a non-negative integer');
    if (this.mode === 'preview') throw new Error('renderFrame() is for export and utility engines');
    if (this.drawing) await this.idle();
    const active = this.requireActive();
    const t = frameTime(index, this.loaded!.output.fps, active.duration);
    // 预取只猜下一个帧号，真正的取样时刻仍由该帧的 update 决定。
    const next = this.mode === 'export' && active.videos.active && t < active.duration
      ? subframeTimes(frameTime(index + 1, this.loaded!.output.fps, active.duration), active.motionBlur === false ? 1 : q.subframes,
        q.shutterAngle, this.loaded!.output.fps, active.duration, [], active.cameraCuts)[0] : undefined;
    const pixels = await this.pixels(this.passOptions(active, t, q, next), o ? 'opaque' : 'straight', o ? hexToLinear(o.key) : [0, 0, 0]);
    this.reportShader();
    return pixels.buffer;
  }

  /**
   * 高质量渲染一帧（docs/path-tracing.md）：带灯光的三维场景用路径追踪画。杂务和导出引擎可用。官网的引擎没有，所以不在 EngineApi 里。
   * 有运动模糊时每个子帧各追踪一次，在线性空间里平均；samples 是每个子帧的采样数
   */
  async renderTraced(index: number, request: TraceRequest, opaque: Opaque | undefined, progress: TraceProgress): Promise<TracedFrame> {
    const o = opaque === undefined ? undefined : OpaqueSchema.parse(opaque);
    const q = FrameQualitySchema.parse(request.quality ?? { subframes: 1, shutterAngle: 0 });
    if (q.pass) throw new Error('render passes do not support path tracing');
    if (!Number.isInteger(index) || index < 0) throw new Error('frame index must be a non-negative integer');
    if (!Number.isInteger(request.samples) || request.samples < 1 || request.samples > TRACE_MAX_SAMPLES) throw new RangeError('invalid sample count');
    if (!(request.weights instanceof ArrayBuffer)) throw new TypeError('denoiser weights are missing');
    if (this.mode === 'preview') throw new Error('renderTraced() is for export and utility engines');
    const active = this.requireActive();
    const { fps } = this.loaded!.output;
    const t = frameTime(index, fps, active.duration);
    // 没有快门时各个子帧是同一刻，画一次就够
    const times = this.sampleTimes(active, t, q.shutterAngle === 0 ? 1 : q.subframes, q.shutterAngle);
    const n = times.length;
    const draw = (at: number) => this.whenReady(active, () => this.pipeline!.renderToPixelsAsync(this.passOptions(active, at, { subframes: 1, shutterAngle: 0 }), o ? 'opaque' : 'straight', o ? hexToLinear(o.key) : [0, 0, 0]));
    let sum: LinearMean | null = null;
    const skies = new FrameSky();
    let session = new TraceSession(skies);
    try {
      if (!this.loadTracer) throw new TraceError('no-gpu', 'path tracing is not available here');
      if (!active.compositor) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
      progress('prepare', 0);
      let traced = 0;
      for (const [k, at] of times.entries()) {
        active.compositor.tracing = session;
        let pixels = await draw(at);
        try {
          // 种子只看帧号和子帧号：从哪一帧开始渲染都一样
          await session.run(() => (this.tracer ??= this.loadTracer!().then((open) => open(request.weights))), request.samples, index * n + k + 1, (stage, done) => progress(stage, (k + done) / n));
          pixels = await draw(at);
          traced++;
        } catch (error) {
          // 场景在这一帧中途才出现或消失：没有它的子帧照常画
          if (!(error instanceof TraceError) || error.reason !== 'no-scene') throw error;
        }
        session.dispose();
        if (n === 1) {
          if (traced === 0) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
          return { ok: true, pixels: pixels.buffer as ArrayBuffer };
        }
        (sum ??= new LinearMean(pixels.length)).add(pixels);
        session = new TraceSession(skies);
      }
      if (traced === 0) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
      return { ok: true, pixels: sum!.result(n).buffer };
    } catch (error) {
      if (error instanceof TraceError && error.reason === 'no-scene') return { ok: false, reason: error.reason, message: error.message };
      // 显卡出过错的设备不再用
      void this.tracer?.then((x) => x.dispose(), () => undefined);
      this.tracer = null;
      if (error instanceof TraceError) return { ok: false, reason: error.reason, message: error.message };
      throw error;
    } finally {
      if (active.compositor) active.compositor.tracing = null;
      session.dispose();
      skies.dispose();
    }
  }

  /**
   * 按顺序走过这些时刻，把画面里第一个带灯光的三维合成当时的样子交给 visit（docs/spectral-gi.md）。
   * 场景是活的，visit 要当场抄走。杂务和导出引擎可用；界面还没有入口，所以不在 EngineApi 里
   */
  async visitTraceSources(times: readonly number[], visit: (source: TraceSource, t: number) => void): Promise<void> {
    if (!times.every((t) => Number.isFinite(t) && t >= 0)) throw new TypeError('invalid times');
    if (this.mode === 'preview') throw new Error('visitTraceSources() is for export and utility engines');
    const active = this.requireActive();
    if (!active.compositor) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
    for (const time of times) {
      const t = Math.min(active.duration, time);
      const reader = new SourceReader();
      active.compositor.tracing = reader;
      try {
        await this.whenReady(active, () => {
          reader.reset();
          return this.pipeline!.renderToPixelsAsync(this.passOptions(active, t, { subframes: 1, shutterAngle: 0 }), 'straight', [0, 0, 0]);
        });
      } finally {
        active.compositor.tracing = null;
      }
      visit(reader.result(), t);
    }
  }

  async readPreview(t: number): Promise<ArrayBuffer> {
    if (this.mode !== 'preview') throw new Error('readPreview() is only for the preview engine');
    await this.render(t);
    // 同一个任务里读，画布还没被提交和清掉
    const gl = this.renderer!.getContext();
    const { width, height } = this.pipeline!.size;
    const raw = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    // 默认帧缓冲的第一行是底部，翻成顶部在前
    const out = new Uint8Array(raw.length);
    const row = width * 4;
    for (let y = 0; y < height; y++) out.set(raw.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    return out.buffer;
  }

  async checkDeterminism(probe: number, others: number[], quality: FrameQuality): Promise<TemplateDiagnostic | null> {
    const q = FrameQualitySchema.parse(quality);
    if (others.length > 64 || [probe, ...others].some((i) => !Number.isInteger(i) || i < 0)) throw new Error('frame indices must be non-negative integers (at most 64 others)');
    if (this.mode === 'preview') throw new Error('checkDeterminism() is for export and utility engines');
    if (this.drawing) await this.idle();
    const active = this.requireActive();
    const fps = this.loaded!.output.fps;
    const render = (index: number) => this.pixels(this.passOptions(active, frameTime(index, fps, active.duration), q), 'straight', [0, 0, 0]);
    // 第一次的结果复制出来：读回缓冲可能被后面的渲染复用
    const first = new Uint8Array(await render(probe));
    for (const i of others) await render(i);
    const second = await render(probe);
    let differing = first.length === second.length ? 0 : Math.max(first.length, second.length);
    for (let k = 0; k < Math.min(first.length, second.length); k++) if (first[k] !== second[k]) differing++;
    if (differing === 0) return null;
    const t = frameTime(probe, fps, active.duration);
    return {
      kind: 'determinism',
      severity: 'warning',
      code: 'render-mismatch',
      message: `frame ${probe} (t = ${t.toFixed(4)} s) changed after rendering frames ${others.join(', ')} in between (${differing} of ${first.length} bytes differ); update(t) must depend only on t`,
      t,
    };
  }

  async renderThumbnail(req: ThumbRequest): Promise<ImageBitmap> {
    const r = ThumbRequestSchema.parse(req);
    if (this.mode === 'preview') throw new Error('renderThumbnail() is for utility and export engines');
    this.requireInit();
    const resources = this.resources!;
    resources.setStamp(r.resourceStamp);
    const { scene, camera } = await buildThumbScene(resources, r.kind, r.id, () => undefined);
    if (this.drawing) await this.idle();
    try {
      const pipeline = this.pipeline!;
      pipeline.setSize(r.size, r.size);
      const pixels = pipeline.renderToPixels({ scene, camera, times: [0], update: (t) => resources.applyAnimations(t) }, 'straight', [0, 0, 0]);
      return await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), r.size, r.size), { premultiplyAlpha: 'none' });
    } finally {
      disposeScene(scene);
      // 导出引擎上的模板仍按原来的输出尺寸渲染
      if (this.loaded) this.pipeline!.setSize(this.loaded.output.width, this.loaded.output.height);
    }
  }

  dispose(): void {
    void this.tracer?.then((x) => x.dispose(), () => undefined);
    this.tracer = null;
    this.disposeActive();
    this.resources?.dispose();
    this.pipeline?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.pipeline = null;
    this.loaded = null;
  }

  // ---- 内部 ----

  /** 等正在画的帧画完，成败不论 */
  private async idle(): Promise<void> {
    while (this.drawing) await this.drawing.catch(() => undefined);
  }

  private async exclusive<T>(draw: () => Promise<T>): Promise<T> {
    const drawing = draw();
    this.drawing = drawing;
    try {
      return await drawing;
    } finally {
      this.drawing = null;
    }
  }

  /** 显卡上下文没了：这时别的报错都是它引起的 */
  private lost(t?: number, cause?: unknown): TemplateError | null {
    return this.renderer!.getContext().isContextLost() ? renderFailure('device-lost', 'the graphics card stopped rendering', t, cause) : null;
  }

  private async pixels(options: ReturnType<Engine['passOptions']>, mode: 'opaque' | 'straight', background: readonly [number, number, number]): Promise<Uint8Array<ArrayBuffer>> {
    const pipeline = this.pipeline!;
    const gl = this.renderer!.getContext();
    // 以前留下的错误不算在这一帧头上
    drainErrors(gl);
    const t = options.times[0];
    const pixels = await this.exclusive(() => this.whenReady(this.requireActive(), () => (pipeline.world.remoted || options.prepare ? pipeline.renderToPixelsAsync(options, mode, background) : pipeline.renderToPixels(options, mode, background))))
      .catch((error: unknown) => { throw this.lost(t, error) ?? error; });
    // 显存不够、上下文没了时 WebGL 不抛错，只是少画东西
    const lost = this.lost(t);
    if (lost) throw lost;
    if (drainErrors(gl)) throw renderFailure('out-of-memory', 'the graphics card ran out of memory', t);
    return pixels;
  }

  private sampleTimes(active: Active, t: number, count: number, angle: number, out?: number[]): number[] {
    const samples = subframeTimes(t, active.motionBlur === false ? 1 : count, angle, this.loaded!.output.fps, active.duration, out, active.cameraCuts);
    if (samples.length > 1 && angle > 0 && active.instance.sameShot) {
      try {
        this.guard.run(() => {
          for (let i = 0; i < samples.length; i++) {
            const sample = samples[i]!;
            if (sample !== t && !active.instance.sameShot!(t, sample)) samples[i] = t;
          }
        });
      } catch (error) {
        throw this.updateFailure(error, t);
      }
    }
    return samples;
  }

  private passOptions(active: Active, t: number, q: FrameQuality, next?: number) {
    const pass = q.pass;
    if (pass && (q.render === 'high' || this.loaded!.shader?.settings.enabled)) throw new Error('render passes require realtime rendering without shader packs');
    return {
      scene: active.scene,
      camera: active.camera(),
      world: this.pipeline!.world,
      mode: q.render,
      ...(pass && {
        drawPass: (target: THREE.WebGLRenderTarget, tk: number, k: number) => {
          if (pass.kind === 'fx' && pass.scene === null) {
            drawFlatEffect(this.renderer!, [{ scene: active.scene, camera: active.camera() }, ...(active.compositor?.surfaces() ?? [])], pass);
          } else {
            if (!active.compositor) throw new Error('render pass: missing 3D scene');
            active.compositor.renderPass(target, pass, tk, k, this.times.length);
          }
        },
      }),
      // 关闭时只在中心时刻取样，动画贴图、逐字效果和几何共用同一时刻。
      times: this.sampleTimes(active, t, q.subframes, q.shutterAngle, this.times),
      update: (tk: number) => {
        active.videos.begin();
        // 动画贴图的帧是 t 的函数，每个子帧更新（2.8）
        this.resources!.applyAnimations(tk);
        // 乱码字（§k）每个游戏刻换一次字形，也是 t 的函数
        for (const tick of active.tickers) tick(tk);
        try {
          this.guard.run(() => {
            active.instance.update(tk);
            this.pipeline!.world.scene = active.controls.at(tk);
          });
          const ready = active.instance.pending?.();
          if (ready) throw new NotReady(ready);
        } catch (error) {
          if (error instanceof NotReady) throw error;
          // 只在出错时分配：正常路径的零分配预算不变
          throw this.updateFailure(error, tk);
        }
      },
      ...(active.videos.active && {
        prepare: (tk: number, k: number) => active.videos.prepare(tk, this.mode === 'export' ? this.times[k + 1] ?? next : undefined).catch((error: unknown) => {
          throw renderFailure('asset-failed', 'could not decode the video frame', tk, error);
        }),
      }),
      compose: (tk: number, k: number) => {
        // 合成按这个子帧的状态画进各自的缓冲（引擎自己的代码，不在确定性拦截里）
        if (active.compositor) {
          try {
            active.compositor.render(active.scene, tk, k, this.times.length);
          } catch (error) {
            if (error instanceof CompositionError) throw new TemplateError(`template update(${tk}) failed: ${error.message}`, { kind: 'update', severity: 'error', code: error.code, message: error.message, t: tk }, { cause: error });
            throw error;
          }
        }
      },
      // 每个子帧的主场景画完（或出错）立即清掉合成缓冲的贴图引用（2.12）
      afterScene: active.compositor ? () => active.compositor!.unbind() : undefined,
    };
  }

  /** update(t) 抛出的东西 → 带诊断的 TemplateError */
  private updateFailure(error: unknown, t: number): TemplateError {
    if (error instanceof TemplateError) return error;
    const url = this.loaded?.moduleUrl ?? null;
    const diagnostic =
      error instanceof DeterminismViolation
        ? diagnosticFromError('determinism', 'forbidden-api', error, url, { t })
        : (scriptDiagnostic('update', error, this.loaded!, t) ?? diagnosticFromError('update', 'update-threw', error, url, { t }));
    return templateError(`template update(${t}) failed`, diagnostic, error);
  }

  private requireInit(): void {
    if (!this.renderer || !this.pipeline || !this.host) throw new Error('engine not initialised');
  }

  private requireActive(): Active {
    const active = this.active;
    if (!active) throw new Error('no template loaded');
    if (active.pendingCompile) {
      const warn = active.pendingCompile;
      delete active.pendingCompile;
      this.precompile(active, warn);
    }
    return active;
  }

  /** 给了 later 时只换下来，释放留给调用方 */
  private disposeActive(reuseWorld = false, later?: Active[]): void {
    this.pipeline?.clearPreviewFrames();
    const active = this.active;
    this.active = null;
    if (!active) return;
    this.paint.forget();
    active.compositor?.unbind();
    if (reuseWorld) this.pipeline?.world.resetScene();
    else this.pipeline?.world.dispose();
    if (later) later.push(active);
    else this.release(active);
  }

  /** 释放一个已经换下来的模板实例 */
  private release(active: Active): void {
    try {
      active.instance.dispose?.();
    } catch (error) {
      this.host?.log('warn', `template dispose() threw: ${error instanceof Error ? error.message : String(error)}`);
    }
    disposeScene(active.scene);
    active.layerTemplates?.dispose();
    active.compositor?.dispose();
    active.videos.dispose();
    for (const t of active.owned) t.dispose();
  }

  /**
   * 只改参数时，旧实例等新实例的着色器编译完再释放：两边的着色器几乎总是一样的，先释放就得全部重新编译。
   * 合成缓冲和贴图到真正画的时候才上传，那时旧的已经放掉，显存不会翻倍
   */
  private async setup(paramsOnly = false): Promise<LoadResult> {
    this.requireInit();
    const old: Active[] = [];
    this.disposeActive(true, paramsOnly ? old : undefined);
    try {
      return await this.build(paramsOnly);
    } finally {
      for (const a of old) this.release(a);
    }
  }

  private async build(paramsOnly: boolean): Promise<LoadResult> {
    const loaded = this.loaded!;

    const warnings: string[] = [];
    const late: string[] = [];
    /** 装载结果已经交出去：之后的警告只能等 warnings() 来取 */
    let reported = false;
    const warn = (message: string) => {
      if (reported) {
        const text = String(message).slice(0, 500);
        if (late.length < MAX_WARNINGS && !late.includes(text)) late.push(text);
      } else if (warnings.length < MAX_WARNINGS) warnings.push(String(message).slice(0, 500));
    };
    const cues: AudioCue[] = [];
    let setupDone = false;
    const resources = this.resources!;
    const owned: THREE.Texture[] = [];
    const tickers: ((t: number) => void)[] = [];
    const videos = new VideoTextures(this.host!, Math.max(loaded.output.width, loaded.output.height), this.mode === 'preview');
    // text.create 是同步的，字体要在 setup 之前载好：默认字体、兜底字体和 font 参数里用到的字体族
    const fonts = await FontRegistry.load(resources, fontFamiliesIn(loaded.manifest.params, loaded.params));

    const scene = new THREE.Scene();
    let camera: THREE.Camera = createDefaultCamera(loaded.stage);
    // 模板有 seed 类型的参数时以它为种子（4.4）；没有参数定义的测试模板沿用 params.seed
    const seedParam = loaded.manifest.params ? seedOf(loaded.manifest.params, loaded.params) : loaded.params.seed;
    const seed = typeof seedParam === 'number' && Number.isFinite(seedParam) ? seedParam : 0;
    const noises = new Map<string, Noise2D>();
    const compositor = new Compositor(this.renderer!, this.pipeline!, loaded.stage, () => !setupDone,
      {
        takes: (t) => this.pipeline!.world.takesComposition(t),
        draw: (target, inner, camera, t, points, beforeOverlay) => this.pipeline!.world.renderComposition(this.renderer!, target, inner, camera, t, points, beforeOverlay),
      });

    const resourceApi = (resources: EngineResources): SetupContext['resources'] => ({
      texture: ((id: string, opts?: { optional?: boolean; filter?: 'nearest' | 'linear' }) => resources.texture(id, warn, opts?.optional === true, opts?.filter ?? 'nearest')) as SetupContext['resources']['texture'],
      block: ((id: string, opts?: { shading?: boolean; optional?: boolean; textures?: TextureSwaps; clean?: number; color?: string }) => createBlockHandle(resources, id, opts, warn)) as SetupContext['resources']['block'],
      item: ((id: string, opts?: { optional?: boolean; textures?: TextureSwaps }) => createItemHandle(resources, id, warn, opts?.optional === true, opts?.textures)) as SetupContext['resources']['item'],
      blockParticle: (state, opts) => blockParticle(resources, state, opts, warn),
      animation: (texture) => textureAnimation(texture),
      video: (value, opts) => {
        if (setupDone) throw new Error('ctx.resources.video() may only be called during setup()');
        return videos.open(value, opts?.referenceOnly === true, warn);
      },
      buildStructure: createStructureBuilder(resources, warn, (texture) => owned.push(texture), () => setupDone),
      structure: ((id: string, opts?: { shading?: boolean; hide?: readonly string[]; cutaway?: boolean; optional?: boolean }) => createStructureHandle(resources, id, opts, warn, (t) => owned.push(t))) as SetupContext['resources']['structure'],
      model: ((id: string, opts?: { optional?: boolean }) => createModelHandle(resources, id, opts?.optional === true, warn, (t) => owned.push(t))) as SetupContext['resources']['model'],
      player: (async (skin: PlayerSkin, opts?: PlayerOptions & { optional?: boolean }) => {
        const { own, of } = dressed(resources, opts?.textures);
        return createPlayerHandle(
          own,
          skin,
          opts,
          warn,
          (item, hand) => createHeldItemObject(of(item), item, hand, warn),
          (item, t) => createHeadItemObject(of(item), item, t, warn),
        );
      }) as SetupContext['resources']['player'],
      entity: (async (id: string, opts?: EntityOptions) => {
        const { own, of } = dressed(resources, opts?.textures);
        return createEntityHandle(
          own,
          id,
          opts,
          warn,
          async (state) => {
            const baked = await own.blockModel(state);
            return baked ? bakedBlockObject(own, baked, warn) : null;
          },
          (item, hand) => createHeldItemObject(of(item), item, hand, warn),
          (item, t) => createHeadItemObject(of(item), item, t, warn),
        );
      }) as SetupContext['resources']['entity'],
    });
    const controls = new SceneControls(() => this.loaded?.shader?.settings);
    const ctx: SetupContext = {
      ...controls.api,
      THREE,
      script: loaded.script?.main ?? null,
      params: Object.freeze({ ...loaded.params }),
      stage: Object.freeze({ ...loaded.stage }),
      scene,
      get camera() {
        return camera;
      },
      setCamera(next) {
        if (!(next instanceof THREE.Camera)) throw new TypeError('setCamera() expects a THREE.Camera');
        camera = next;
      },
      createStageCamera: (opts) => createStageCamera(loaded.stage, opts.fov),
      resources: resourceApi(resources),
      text: {
        create: (opts) => fonts.create(opts, warn, owned, { pixelScale: loaded.stage.pixelScale, seed, tickers }),
        rasterize: (opts) => fonts.rasterize(opts, warn),
      },
      sprite: { create: (texture, opts) => createSprite(texture, opts, warn) },
      compositions: compositor.api(),
      random: (key = '') => createRng(seed, String(key)),
      noise2D: (x, y, key = '') => {
        const k = String(key);
        let fn = noises.get(k);
        if (!fn) {
          fn = createNoise2D(seed, k);
          noises.set(k, fn);
        }
        return fn(x, y);
      },
      ease,
      math,
      time: { segment },
      audio: {
        cue(sound, at, opts = {}) {
          if (setupDone) {
            const message = 'ctx.audio.cue() may only be called during setup()';
            // 这个 Error 的调用栈里有模板调用它的那一行
            throw new TemplateError(message, diagnosticFromError('update', 'audio-cue-outside-setup', new Error(message), loaded.moduleUrl, { message }));
          }
          if (sound === null) return;
          if (typeof sound !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) throw new TypeError('invalid audio cue');
          // 空间音效的声源位置（相对听者，单位格；2026-11 反馈）：原样带给宿主
          const p = opts.position;
          if (p !== undefined && (typeof p !== 'object' || p === null || ![p.x, p.y, p.z].every((v) => typeof v === 'number' && Number.isFinite(v)))) throw new TypeError('invalid audio cue position');
          const timing = AudioClipTimingSchema.parse({
            ...(opts.offset !== undefined && { offset: opts.offset }),
            ...(opts.trimStart !== undefined && { trimStart: opts.trimStart }),
            ...(opts.duration !== undefined && { duration: opts.duration }),
            ...(opts.fadeIn !== undefined && { fadeIn: opts.fadeIn }),
            ...(opts.fadeOut !== undefined && { fadeOut: opts.fadeOut }),
            ...(opts.gainKeys !== undefined && { gainKeys: opts.gainKeys }),
          });
          cues.push({ sound, at, gain: opts.gain ?? 1, rate: opts.rate ?? 1, pan: opts.pan ?? 0, variant: null, ...timing, ...(p ? { spatial: { x: p.x, y: p.y, z: p.z } } : {}) });
        },
      },
      warn,
    };

    const layerTemplates = loaded.layerModules ? new LayerTemplateScope() : null;
    if (layerTemplates && loaded.layerModules) layerTemplates.attach(ctx, {
      modules: loaded.layerModules, resources, resourceApi, owned, locale: loaded.locale,
      canCreate: () => !setupDone, validate: validateInstance, preview: this.mode === 'preview',
    });
    let instance: TemplateInstance;
    let cameraCuts: readonly number[] | undefined;
    try {
      instance = validateInstance(await loaded.module.setup(ctx));
      const cuts = instance.cameraCuts;
      if (cuts !== undefined) {
        // 解析出一份快照，模板后续修改数组也不会影响采样。先限制数组长度，避免为畸形输入分配过大。
        const result = Array.isArray(cuts) && cuts.length <= 256_000 && CameraCutsSchema.safeParse(cuts);
        if (!result || !result.success || (result.data.at(-1) ?? 0) >= instance.duration) {
          throw contractError('setup', 'bad-instance', 'instance.cameraCuts must be strictly increasing within (0, duration)');
        }
        cameraCuts = result.data;
      }
    } catch (error) {
      this.pipeline?.world.dispose();
      disposeScene(scene);
      layerTemplates?.dispose();
      compositor.dispose();
      videos.dispose();
      for (const t of owned) t.dispose();
      if (error instanceof TemplateError) throw error;
      if (error instanceof AssetError) throw renderFailure('asset-failed', `an asset could not be loaded: ${error.message}`, undefined, error);
      throw templateError('template setup() failed', scriptDiagnostic('setup', error, loaded) ?? diagnosticFromError('setup', 'setup-threw', error, loaded.moduleUrl), error);
    } finally {
      setupDone = true;
    }
    const cutTime = instance.cutTime ?? null;
    const control = loaded.manifest.params?.find((p) => p.type === 'boolean' && p.controlsMotionBlur);
    const motionBlur = control ? loaded.params[control.key] === true : undefined;
    this.active = { controls, instance, cameraCuts, motionBlur, scene, owned, videos, tickers, camera: () => camera, duration: instance.duration, cutTime, warnings: late, installed: false, seen: new Set() };
    if (layerTemplates) this.active.layerTemplates = layerTemplates;
    if (compositor.count > 0) {
      this.active.compositor = compositor;
      this.warnCompositionMemory(compositor, loaded.output, warn);
    } else compositor.dispose();
    this.paint.apply(this.paintScenes());
    // 预编译着色器：编译失败在这次装载的警告里出现，而不是只在控制台
    if (!paramsOnly) await this.pipeline!.loadWorld(loaded.shader, loaded.output.fps, this.mode === 'export');
    if (this.compileOnFirstFrame) this.active.pendingCompile = warn;
    else this.precompile(this.active, warn);
    const audioCues = await this.pickVariants(cues, seed);
    reported = true;
    return { duration: instance.duration, cutTime, audioCues, warnings, shaderIssue: this.pipeline!.world.issue };
  }

  /** 预览和导出仍在装载时编译。模板库确认要取帧后也执行相同的编译和链接检查。 */
  private precompile(active: Active, warn: (message: string) => void): void {
    this.shaderWarn = warn;
    try {
      this.pipeline!.compileScene(active.scene, active.camera());
      active.compositor?.compile((s, c) => this.pipeline!.compileScene(s, c));
    } catch (error) {
      this.host?.log('warn', `shader precompile failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.shaderWarn = null;
    }
  }

  /** 全部合成同时画时，在输出分辨率下超过显存上限：装载时给一条警告（真正画到超出的帧是 composition-memory 诊断） */
  private warnCompositionMemory(compositor: Compositor, output: LoadRequest['output'], warn: (message: string) => void): void {
    // 超过 8 个舞台面积的是长片：各段轮流出现，全加起来没有意义。真画多了的那一帧照样报 composition-memory
    if (compositor.coverage > 8 + 1e-9) return;
    const gl = this.renderer!.getContext();
    const maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
    const scale = Math.max(output.width, output.height) * SUPERSAMPLE <= maxSize ? SUPERSAMPLE : 1;
    const pixels = compositor.pixelsAt(output.width, output.height, scale);
    if (pixels > COMPOSITION_LIMITS.maxPixels) {
      warn(`compositions need ${pixels} buffer pixels at ${output.width} × ${output.height} if all are drawn at once, more than the limit of ${COMPOSITION_LIMITS.maxPixels}; frames that draw too many fail with composition-memory`);
    }
  }

  /**
   * 给每个 cue 选定音效变体（02-engine.md 2.10）：同一事件的第 n 个 cue 用 random('sound:' + 事件 + ':' + n)，
   * 和模板的 ctx.random 是同一个生成器，所以预览和导出（以及两次装载）选到同一个。资源栈里没有这个事件时 variant 为 null。
   */
  private async pickVariants(cues: readonly AudioCue[], seed: number): Promise<AudioCue[]> {
    const resources = this.resources!;
    const ordinal = new Map<string, number>();
    const out: AudioCue[] = [];
    for (const cue of cues) {
      const n = ordinal.get(cue.sound) ?? 0;
      ordinal.set(cue.sound, n + 1);
      const variants = await resources.soundVariants(cue.sound);
      const picked = pickSoundVariant(variants, createRng(seed, `sound:${cue.sound}:${n}`).next());
      out.push({ ...cue, variant: picked ? { file: picked.file, volume: picked.volume, pitch: picked.pitch, ...(picked.attenuation !== undefined ? { attenuation: picked.attenuation } : {}) } : null });
    }
    return out;
  }
}
