// 帧管线（docs/02-engine.md 2.6）：子帧 → sceneRT（RGBA16F、线性、2×2 超采样、预乘 alpha）
// → 可选的全屏后处理 → 2×2 平均后加法累积进 accumRT（RGBA16F）→ 全屏 resolve 着色器输出到 8 位目标。
//
// 抗锯齿用 2×2 超采样而不是规格写的 MSAA 4×：实测硬件的多重采样 resolve 不是逐位可复现的（NVIDIA/D3D11 上同一帧
// 反复渲染，恰好落在取整边界上的像素会在 127/128 之间跳），破坏 T-ENG-1。超采样的平均在我们自己的着色器里按固定顺序做，
// 结果只取决于输入（docs/decisions.md M3“多重采样 resolve 不确定”）。显存与 MSAA 4× 相同。
import type { LoadRequest } from '@allay/template-sdk';
import { ShaderWorld } from './shaders/world';
import {
  AddEquation,
  BufferGeometry,
  CustomBlending,
  DepthTexture,
  Float32BufferAttribute,
  GLSL3,
  HalfFloatType,
  Mesh,
  NearestFilter,
  NoBlending,
  OneFactor,
  OrthographicCamera,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type IUniform,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { PostHandle } from '@allay/template-sdk';
import type { Clipper } from './clip';

/** resolve 的三种模式 */
export type ResolveMode = 'preview' | 'straight' | 'opaque';
const MODE_CODE: Record<ResolveMode, number> = { preview: 0, straight: 1, opaque: 2 };

const VERTEX = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// 把子帧按权重 1/N 加进 accumRT（混合方式是 ONE, ONE）
/** 超采样倍数（每边） */
export const SUPERSAMPLE = 2;

/**
 * 当前渲染的一个输出像素在 sceneRT 里有几个像素（每边，即实际的超采样倍数）。按输出像素取样的材质（ctx.text.create 的 crisp）
 * 共用这个 uniform；每次渲染子帧前由 FramePipeline 写入。
 */
export const outputPixelUniform: { value: number } = { value: SUPERSAMPLE };

// 把 sceneRT 的 uScale × uScale 个像素按固定顺序平均，乘上权重（1/N）累积进 accumRT
const ACCUMULATE = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tSrc;
uniform float uWeight;
uniform int uScale;
out highp vec4 fragColor;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uScale;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < uScale; y++) {
    vec4 row = vec4(0.0);
    for (int x = 0; x < uScale; x++) row += texelFetch(tSrc, base + ivec2(x, y), 0);
    sum += row;
  }
  fragColor = sum * (uWeight / float(uScale * uScale));
}`;

// 源缓冲是线性、预乘 alpha。
// 预览：反预乘 → 线性转 sRGB → 再预乘（canvas 是 premultipliedAlpha: true）。
// 导出（透明）：反预乘 rgb / max(a, 1e-5) → 线性转 sRGB，输出直通 alpha。
// 导出（不透明）：在线性空间盖到底色上 → 转 sRGB，alpha 写 1。
// uFlipY 为真时采样翻转 v，这样 readPixels 读出的第一行就是画面顶部，CPU 不用再翻。
//
// 8 位的量化由着色器自己做（docs/decisions.md“8 位量化由引擎自己做”）：直通的 sRGB 和 alpha 先四舍五入成整数，
// 预览的预乘值用同一组整数算 round(s × a / 255)（整数运算），再按 (q + 0.25) / 255 写出。
// GL 和 D3D 只要求浮点转 8 位时落在最近的两个整数之一，有的驱动就近、有的截断；q + 0.25 无论哪种都存成 q，
// 所以预览和导出的 8 位值只取决于这里的整数，不取决于驱动。
const RESOLVE = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D tSrc;
uniform int uMode;
uniform bool uFlipY;
uniform vec3 uBackground;
out highp vec4 fragColor;

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

ivec3 quantize(vec3 v) {
  return ivec3(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));
}

vec4 store(ivec3 rgb, int a) {
  return (vec4(vec3(rgb), float(a)) + 0.25) / 255.0;
}

void main() {
  ivec2 size = textureSize(tSrc, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (uFlipY) p.y = size.y - 1 - p.y;
  vec4 c = texelFetch(tSrc, p, 0);
  float a = clamp(c.a, 0.0, 1.0);
  if (uMode == 2) {
    fragColor = store(quantize(linearToSrgb(c.rgb + uBackground * (1.0 - a))), 255);
    return;
  }
  ivec3 s = quantize(linearToSrgb(c.rgb / max(a, 1e-5)));
  int qa = int(floor(a * 255.0 + 0.5));
  fragColor = uMode == 0 ? store((s * qa + 127) / 255, qa) : store(s, qa);
}`;

function fullscreenTriangle(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

function halfFloatTarget(width: number, height: number, samples: number, depth: boolean): WebGLRenderTarget {
  const rt = new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    format: RGBAFormat,
    samples,
    depthBuffer: depth,
    stencilBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  return rt;
}

// Three r187 的 WebGLRenderer.setProgram 对全屏 Mesh + RawShaderMaterial 也会写这些 uniform。
// 三个模型矩阵在自定义 uniform 上传后写入，dfgLUT 则会被直接替换贴图。精灵专用的 center 等不受影响。
const RESERVED_POST_UNIFORMS = new Set([
  'main', 'post', 'fragColor', 'SHADER_TYPE', 'SHADER_NAME',
  'modelMatrix', 'modelViewMatrix', 'normalMatrix', 'projectionMatrix', 'viewMatrix',
  'cameraPosition', 'isOrthographic', 'logDepthBufFC', 'receiveShadow', 'toneMappingExposure', 'dfgLUT',
]);

/** 全屏材质归这次 setup 所有。模板只拿到开关和自己提供的 uniform。 */
export class ScenePost {
  readonly handle: PostHandle;
  readonly material: RawShaderMaterial;
  readonly resolution = new Vector2();
  private readonly bindings: { source: IUniform<unknown>; target: IUniform<unknown> }[] = [];

  constructor(fragment: string, uniforms: Record<string, IUniform> = {}) {
    if (typeof fragment !== 'string' || !fragment.trim()) throw new TypeError('post() expects GLSL source');
    if (!uniforms || typeof uniforms !== 'object' || Array.isArray(uniforms)) throw new TypeError('invalid post uniforms');
    const inputs: Record<string, IUniform> = {
      sceneColor: { value: null },
      sceneDepth: { value: null },
      resolution: { value: this.resolution },
      pixelScale: { value: 1 },
    };
    const targets = new Map<IUniform<unknown>, IUniform<unknown>>();
    for (const name of Object.keys(uniforms)) {
      if (!/^[a-zA-Z_]\w*$/.test(name) || name.startsWith('gl_') || name.includes('__') || name in inputs || RESERVED_POST_UNIFORMS.has(name)) {
        throw new TypeError(`reserved or invalid post uniform: ${name}`);
      }
      // 注册时只接受自有数据属性，不触发映射或 value 上的 getter。Three 上传时还会读 needsUpdate，
      // 由引擎持有外层包装。向量和数组等内部的访问在实际上传时由 guardPost 保护。
      const entry = Object.getOwnPropertyDescriptor(uniforms, name);
      const source: IUniform<unknown> | undefined = entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
      if (!source || typeof source !== 'object') throw new TypeError(`invalid post uniform: ${name}`);
      let target = targets.get(source);
      if (!target) {
        const descriptor = Object.getOwnPropertyDescriptor(source, 'value');
        if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError(`invalid post uniform: ${name}`);
        target = { value: descriptor.value };
        targets.set(source, target);
        this.bindings.push({ source, target });
      }
      inputs[name] = target;
    }
    let enabled = true;
    // 管线在 update 之后读开关，保留 setter，固定 getter，避免在渲染阶段调用模板替换的取值函数。
    this.handle = Object.freeze({
      get enabled() {
        return enabled;
      },
      set enabled(value: boolean) {
        if (typeof value !== 'boolean') throw new TypeError('invalid post enabled');
        enabled = value;
      },
    });
    this.material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        precision highp float;
        precision highp int;
        precision highp sampler2D;
        uniform sampler2D sceneColor, sceneDepth;
        uniform vec2 resolution;
        uniform float pixelScale;
        out vec4 fragColor;
        ${fragment}
        void main() { fragColor = post(gl_FragCoord.xy / resolution); }
      `,
      uniforms: inputs,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
  }

  /** 每个子帧在 update(t) 之后、退出同一个确定性保护之前调用。只同步引用，复用包装对象和贴图。 */
  syncUniforms(): void {
    if (!this.handle.enabled) return;
    for (let i = 0; i < this.bindings.length; i++) {
      const binding = this.bindings[i]!;
      binding.target.value = binding.source.value;
    }
  }
}

export interface PipelineRenderOptions {
  clipper?: Clipper;
  post?: ScenePost;
  scene: Scene;
  camera: Camera;
  /** 只由模板渲染传入。方块和物品缩略图不继承当前模板的光影或镜头灯。 */
  world?: ShaderWorld;
  /** 子帧时间；长度就是 N */
  times: readonly number[];
  /** 在每个子帧前调用，在同一次确定性保护内依次执行模板的 update 和 post?.syncUniforms()。 */
  update(t: number): void;
  /**
   * 每个子帧的 update 和主场景渲染结束后调用，不论正常结束还是抛错（包括最后一个子帧）。
   * 引擎用它清掉离屏合成的贴图引用（2.12）
   */
  afterScene?(): void;
}

export class FramePipeline {
  readonly world = new ShaderWorld();
  async loadWorld(shader: LoadRequest['shader'], fps: number, strict: boolean) {
    await this.world.load(shader, this.renderer, this.sceneRT, fps, strict);
  }
  private width: number;
  private height: number;
  /** 实际的超采样倍数：输出的 2 倍超过显卡的最大尺寸时退回 1（不抗锯齿） */
  private scale = SUPERSAMPLE;
  private readonly maxSize: number;
  private sceneRT: WebGLRenderTarget;
  private postRT: WebGLRenderTarget | null = null;
  private accumRT: WebGLRenderTarget;
  // 帧缓存直接保留已累积的 RGBA16F，命中仍走相同的预览 resolve。额外显存最多 48 MiB、12 帧。
  private readonly previewFrames = new Map<string, WebGLRenderTarget>();

  clearPreviewFrames(): void {
    for (const rt of this.previewFrames.values()) rt.dispose();
    this.previewFrames.clear();
  }
  private outRT: WebGLRenderTarget | null = null;

  private readonly passScene = new Scene();
  private readonly passCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly passMesh: Mesh;
  private readonly accumulate: RawShaderMaterial;
  private readonly resolve: RawShaderMaterial;

  constructor(
    private readonly renderer: WebGLRenderer,
    width: number,
    height: number,
    private readonly withOutputTarget: boolean,
    private readonly guardPost?: (t: number, draw: () => void) => void,
  ) {
    this.width = width;
    this.height = height;
    const gl = renderer.getContext();
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
    this.scale = this.scaleFor(width, height);
    this.sceneRT = halfFloatTarget(width * this.scale, height * this.scale, 0, true);
    this.accumRT = halfFloatTarget(width, height, 0, false);
    if (withOutputTarget) this.outRT = this.makeOutputTarget();

    this.accumulate = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: ACCUMULATE,
      uniforms: { tSrc: { value: null }, uWeight: { value: 1 }, uScale: { value: SUPERSAMPLE } },
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendEquationAlpha: AddEquation,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.resolve = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: RESOLVE,
      uniforms: {
        tSrc: { value: null },
        uMode: { value: 0 },
        uFlipY: { value: false },
        uBackground: { value: new Vector3() },
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.passMesh = new Mesh(fullscreenTriangle(), this.accumulate);
    this.passMesh.frustumCulled = false;
    this.passScene.add(this.passMesh);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /** 当前的超采样倍数（诊断用） */
  get supersample(): number {
    return this.scale;
  }

  private scaleFor(width: number, height: number): number {
    return Math.max(width, height) * SUPERSAMPLE <= this.maxSize ? SUPERSAMPLE : 1;
  }

  setSize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.clearPreviewFrames();
    this.width = width;
    this.height = height;
    this.scale = this.scaleFor(width, height);
    this.sceneRT.setSize(width * this.scale, height * this.scale);
    this.postRT?.setSize(this.sceneRT.width, this.sceneRT.height);
    this.accumRT.setSize(width, height);
    this.outRT?.setSize(width, height);
  }

  /**
   * 按场景渲染时的目标（sceneRT）预先编译场景里的着色器，并逐个检查链接结果。
   * 着色器编译失败时 Three 调用 renderer.debug.onShaderError（引擎在 init 里设好，记成模板警告）。
   */
  compileScene(scene: Object3D, camera: Camera, post?: ScenePost, onError?: (error: unknown) => void): void {
    const { renderer } = this;
    // Three 在处理 #include 或材质钩子时可能直接抛错，尚未进入 onShaderError。
    const attempt = (check: () => void) => {
      try {
        check();
      } catch (error) {
        if (!onError) throw error;
        onError(error);
      }
    };
    renderer.setRenderTarget(this.sceneRT);
    try {
      attempt(() => renderer.compile(scene, camera));
      if (post) {
        this.passMesh.material = post.material;
        attempt(() => renderer.compile(this.passScene, this.passCamera));
      }
      // 链接结果在程序第一次被使用时才检查（WebGLProgram 的 onFirstUse），这里主动触发一次
      for (const program of renderer.info.programs ?? []) attempt(() => program.getUniforms());
    } finally {
      this.passMesh.material = this.accumulate;
      renderer.setRenderTarget(null);
    }
  }

  /** 首次真正启用时将深度附件换成可采样贴图。Three 会在目标改尺寸、重新绑定时同步所持有的深度贴图。 */
  private enablePost(): void {
    const rt = this.sceneRT;
    rt.dispose();
    rt.depthTexture = new DepthTexture(rt.width, rt.height, UnsignedIntType);
    this.postRT = halfFloatTarget(rt.width, rt.height, 0, false);
  }

  /** 子帧间只切换采样来源。换模板时再释放附加缓冲，恢复普通深度附件。 */
  releasePost(): void {
    if (!this.postRT) return;
    this.accumulate.uniforms.tSrc!.value = null;
    this.postRT.dispose();
    this.postRT = null;
    this.sceneRT.dispose();
    this.sceneRT.depthTexture = null;
  }

  // Three 在 render 内才展开 uniform 的向量分量、数组和结构体。复用回调，避免逐子帧复制这些值。
  private readonly drawPost = () => this.renderer.render(this.passScene, this.passCamera);

  private renderPost(post: ScenePost, t: number): Texture {
    const { renderer, sceneRT } = this;
    const target = this.postRT!;
    renderer.setRenderTarget(target);
    // post() 允许 discard，即使主场景有实色背景也要从全透明开始。
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    const uniforms = post.material.uniforms;
    post.resolution.set(sceneRT.width, sceneRT.height);
    uniforms.pixelScale!.value = this.scale;
    uniforms.sceneColor!.value = sceneRT.texture;
    uniforms.sceneDepth!.value = sceneRT.depthTexture;
    this.passMesh.material = post.material;
    try {
      if (this.guardPost) this.guardPost(t, this.drawPost);
      else this.drawPost();
      return target.texture;
    } finally {
      uniforms.sceneColor!.value = null;
      uniforms.sceneDepth!.value = null;
      this.passMesh.material = this.accumulate;
    }
  }

  /** 渲染所有子帧，返回存着线性、预乘 alpha 结果的纹理 */
  private renderSubframes(opts: PipelineRenderOptions): Texture {
    const { renderer } = this;
    opts.world?.beginFrame();
    const n = opts.times.length;
    renderer.setClearColor(0x000000, 0);

    // N = 1 也经过累积通道：超采样的平均在那里做（权重 1，加到清空的 accumRT 上，结果与直接写入相同）
    renderer.setRenderTarget(this.accumRT);
    renderer.clear(true, false, false);
    this.accumulate.uniforms.uWeight!.value = 1 / n;
    this.accumulate.uniforms.uScale!.value = this.scale;
    outputPixelUniform.value = this.scale;
    for (let k = 0; k < n; k++) {
      let post: ScenePost | undefined;
      try {
        opts.update(opts.times[k]!);
        if (opts.post?.handle.enabled) {
          post = opts.post;
          if (!this.postRT) this.enablePost();
        }
        opts.clipper?.setViewport(this.sceneRT);
        renderer.setRenderTarget(this.sceneRT);
        renderer.clear(true, true, false);
        if (!opts.world?.render(renderer, this.sceneRT, opts.scene, opts.camera, opts.times[k]!)) renderer.render(opts.scene, opts.camera);
      } finally {
        opts.afterScene?.();
      }

      this.accumulate.uniforms.tSrc!.value = post ? this.renderPost(post, opts.times[k]!) : this.sceneRT.texture;
      renderer.setRenderTarget(this.accumRT);
      this.passMesh.material = this.accumulate;
      renderer.render(this.passScene, this.passCamera);
    }
    return this.accumRT.texture;
  }

  private runResolve(source: Texture, mode: ResolveMode, flipY: boolean, background: readonly [number, number, number]): void {
    const u = this.resolve.uniforms;
    u.tSrc!.value = source;
    u.uMode!.value = MODE_CODE[mode];
    u.uFlipY!.value = flipY;
    (u.uBackground!.value as Vector3).set(background[0], background[1], background[2]);
    this.passMesh.material = this.resolve;
    this.renderer.render(this.passScene, this.passCamera);
  }

  /** 预览：画到 canvas（默认帧缓冲） */
  renderToCanvas(opts: PipelineRenderOptions, key?: string): boolean {
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      const hit = key === undefined ? undefined : this.previewFrames.get(key);
      const source = hit?.texture ?? this.renderSubframes(opts);
      this.renderer.setRenderTarget(null);
      this.runResolve(source, 'preview', false, [0, 0, 0]);
      if (key !== undefined) {
        const limit = Math.min(12, Math.floor((48 * 1024 * 1024) / (this.width * this.height * 8)));
        if (hit) {
          this.previewFrames.delete(key);
          this.previewFrames.set(key, hit);
        } else if (limit > 0) {
          // 只有完整渲染成功才把累积缓冲移入缓存。满时复用最久未访问的目标作为下次累积缓冲。
          const oldest = this.previewFrames.size >= limit ? this.previewFrames.keys().next().value : undefined;
          const spare = oldest !== undefined ? this.previewFrames.get(oldest)! : halfFloatTarget(this.width, this.height, 0, false);
          if (oldest !== undefined) this.previewFrames.delete(oldest);
          this.previewFrames.set(key, this.accumRT);
          this.accumRT = spare;
        }
      }
      return !!hit;
    } catch (error) {
      this.renderer.setRenderTarget(null);
      throw error;
    } finally {
      this.renderer.autoClear = autoClear;
    }
  }

  /**
   * 导出：resolve 到 8 位目标并读回。返回直通 alpha（或不透明）的 RGBA8，第一行是画面顶部。
   * background 是线性 RGB，只在 opaque 模式下用。
   */
  renderToPixels(opts: PipelineRenderOptions, mode: Exclude<ResolveMode, 'preview'>, background: readonly [number, number, number]): Uint8Array<ArrayBuffer> {
    if (!this.outRT) throw new Error('this pipeline has no output target');
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      const source = this.renderSubframes(opts);
      this.renderer.setRenderTarget(this.outRT);
      this.runResolve(source, mode, true, background);
      const pixels = new Uint8Array(this.width * this.height * 4);
      this.renderer.readRenderTargetPixels(this.outRT, 0, 0, this.width, this.height, pixels);
      return pixels;
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.autoClear = autoClear;
    }
  }

  private makeOutputTarget(): WebGLRenderTarget {
    return new WebGLRenderTarget(this.width, this.height, {
      type: UnsignedByteType,
      format: RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
  }

  dispose(): void {
    this.clearPreviewFrames();
    this.postRT?.dispose();
    this.world.dispose();
    this.sceneRT.dispose();
    this.accumRT.dispose();
    this.outRT?.dispose();
    this.accumulate.dispose();
    this.resolve.dispose();
    this.passMesh.geometry.dispose();
  }
}
