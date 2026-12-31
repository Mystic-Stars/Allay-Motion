// 离屏合成（docs/02-engine.md 2.12）：ctx.compositions 背后的实现。模板只拿到场景、相机和一个显示用的平面，
// 渲染器、渲染目标和贴图都留在这里。每个子帧在 update(t) 之后从 ctx.scene 出发画用得到的合成（先画里层），
// 遮罩烘进使用者自己的缓冲，所以链式、共用的遮罩只画一次、按同一个结果算。
import {
  AddEquation,
  BufferGeometry,
  Camera,
  CustomBlending,
  DepthTexture,
  DoubleSide,
  DstColorFactor,
  Float32BufferAttribute,
  FramebufferTexture,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusDstColorFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SrcAlphaFactor,
  UnsignedIntType,
  WebGLRenderTarget,
  ZeroFactor,
  type Texture,
  type Vector4,
  type BlendingDstFactor,
  type BlendingSrcFactor,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import type { Composition, CompositionApi, CompositionBlend, CompositionEffects, CompositionLighting, CompositionLimits, CompositionLook, CompositionOptions, CompositionSurface, MatteMode, StageInfo } from '@allay/template-sdk';
import { createShadowTarget, fadeLimit, fadePasses, LightRig, LightState, POINT_SHADOW_TILE, pointShadowPixels, sceneOpacities, setSurface, SHADOW_BYTES_PER_PIXEL, SHADOW_MAP_SIZE } from './lighting';
import { LookRig, LookState } from './look';
import { isTraced } from './path-trace/scene';
import type { TraceSession } from './path-trace/session';
import { createDefaultCamera, createStageCamera } from './stage';
import type { RenderPassRequest } from '@allay/template-sdk';
import { drawScenePass, passObjects } from './render-pass';

/**
 * 上限。maxPixels 按显存算：每个缓冲像素 12 字节（RGBA16F 8 字节 + 24 位深度 4 字节），1.2 亿像素约 1.3 GiB，
 * 另外主管线在 4K 时约占 0.5 GiB。4K（超采样后 7680 × 4320）一个舞台大小的合成 3318 万像素，同时画 3 个；三维场景全部打开时一个约 1.15 亿。
 * maxCount、maxArea 只防失控的循环：没画到的合成不占缓冲，长片可以有几百个，真正的限制是同一刻画到的 maxPixels。
 */
export const COMPOSITION_LIMITS: CompositionLimits = Object.freeze({ maxCount: 1024, maxDepth: 8, maxArea: 1024, maxSide: 4, maxPixels: 120_000_000 });

/** 合成连续这么多轮（子帧）没画到就放掉缓冲：隔几帧又出现的不用反复分配 */
const IDLE_PASSES = 240;

/** 渲染合成时的问题，引擎转成 update 诊断（code 即诊断码） */
export class CompositionError extends Error {
  constructor(
    readonly code: 'composition-depth' | 'composition-cycle' | 'composition-memory' | 'composition-size',
    message: string,
  ) {
    super(message);
    this.name = 'CompositionError';
  }
}

/** 合成渲染时要用的管线状态：主画面的尺寸和超采样倍数决定合成缓冲的像素密度 */
export interface CompositorTarget {
  readonly size: { width: number; height: number };
  readonly supersample: number;
}

const DISPLAY_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// 缓冲里已经是线性、预乘 alpha（遮罩也已烘进去），显示时只乘整体不透明度，按预乘的方式混合。
// 开着调色时先反预乘、换到 sRGB 编码做亮度、对比度、色相、饱和度、着色，再换回线性；开着投影时把按偏移取的
// （模糊过的）alpha 乘投影色垫在画面下面。两者都关时不进分支，画面与没有这些效果时逐位相同
const DISPLAY_FRAGMENT = /* glsl */ `
uniform sampler2D tMap;
uniform float uOpacity;
uniform sampler2D tBackdrop;
uniform int uMode;
uniform int uColorOn;
uniform vec4 uAdjust;
uniform vec4 uTint;
uniform int uShadowOn;
uniform sampler2D tShadow;
uniform vec4 uShadow;
uniform vec2 uShadowShift;
varying vec2 vUv;
vec3 toSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
// uAdjust = (亮度, 对比度, 色相弧度, 饱和度)，uTint = (sRGB 颜色, 强度)
vec3 adjustColor(vec3 lin) {
  vec3 c = toSrgb(lin) + uAdjust.x;
  c = (c - 0.5) * (1.0 + uAdjust.y) + 0.5;
  if (uAdjust.z != 0.0) {
    float co = cos(uAdjust.z);
    float si = sin(uAdjust.z);
    vec3 k = vec3(0.57735026919);
    c = c * co + cross(k, c) * si + k * dot(k, c) * (1.0 - co);
  }
  const vec3 W = vec3(0.2126, 0.7152, 0.0722);
  c = mix(vec3(dot(c, W)), c, 1.0 + uAdjust.w);
  c = mix(c, uTint.rgb * dot(c, W), uTint.a);
  return toLinear(clamp(c, 0.0, 1.0));
}
// 直通线性色按 W3C 可分离混合公式运算。重叠以外保留源色，最后交给预乘 source-over。
vec3 blendColor(vec3 b, vec3 s) {
  if (uMode == 1) return mix(2.0*b*s, 1.0-2.0*(1.0-b)*(1.0-s), step(vec3(0.5), b));
  if (uMode == 2) {
    vec3 d = mix(((16.0*b-12.0)*b+4.0)*b, sqrt(max(b, vec3(0.0))), step(vec3(0.25), b));
    return mix(b-(1.0-2.0*s)*b*(1.0-b), b+(2.0*s-1.0)*(d-b), step(vec3(0.5), s));
  }
  return abs(b-s);
}
void main() {
  vec4 src = texture2D(tMap, vUv);
  if (uColorOn != 0 && src.a > 0.0) src.rgb = adjustColor(src.rgb / src.a) * src.a;
  if (uShadowOn != 0) {
    vec2 at = vUv - uShadowShift;
    float a = (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) ? 0.0 : texture2D(tShadow, at).a * uShadow.a;
    src += vec4(uShadow.rgb, 1.0) * a * (1.0 - src.a);
  }
  src *= uOpacity;
  if (uMode != 0 && src.a > 0.0) {
    vec4 dst = texelFetch(tBackdrop, ivec2(gl_FragCoord.xy), 0);
    if (dst.a > 0.0) src.rgb = mix(src.rgb, src.a * blendColor(dst.rgb / dst.a, src.rgb / src.a), dst.a);
  }
  gl_FragColor = src;
}`;

const BAKE_VERTEX = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// 把遮罩乘进使用者的缓冲：混合是 (ZERO, SRC_ALPHA)，dst × 输出的 alpha。按缓冲自己的像素中心取遮罩源的 UV，
// 同尺寸时恰好落在遮罩源的像素中心上
const BAKE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tMatte;
uniform vec2 uInvSize;
uniform float uOpacity;
uniform bool uInvert;
out highp vec4 fragColor;
void main() {
  float a = clamp(texture(tMatte, gl_FragCoord.xy * uInvSize).a * uOpacity, 0.0, 1.0);
  fragColor = vec4(0.0, 0.0, 0.0, uInvert ? 1.0 - a : a);
}`;

// 半透明分几遍画时，把每一遍乘权重加起来；最后按权重 1 抄回去
const SUM_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tMap;
uniform float uWeight;
out highp vec4 fragColor;
void main() {
  fragColor = texelFetch(tMap, ivec2(gl_FragCoord.xy), 0) * uWeight;
}`;

// 追踪好的画面是输出的尺寸，放大回超采样的缓冲：每个像素照抄，降采样时正好还原
const PLACE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tMap;
uniform vec2 uInvSize;
out highp vec4 fragColor;
void main() {
  fragColor = texelFetch(tMap, ivec2(gl_FragCoord.xy * uInvSize * vec2(textureSize(tMap, 0))), 0);
}`;

/** 模糊每一侧最多的采样点数 */
const MAX_TAPS = 64;

// 可分离的高斯模糊：沿 uDir（缓冲像素步长 × 采样间距）两侧各取 uTaps 个点，缓冲外当作透明，结果乘 uGain。
// 模糊时直接覆盖目标；发光的第二遍按预乘 alpha 相加（ONE, ONE）叠回合成自己的缓冲
const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tMap;
uniform vec2 uInvSize;
uniform vec2 uDir;
uniform int uTaps;
uniform float uSigma;
uniform float uGain;
out highp vec4 fragColor;
vec4 tap(vec2 uv) {
  return (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture(tMap, uv);
}
void main() {
  vec2 uv = gl_FragCoord.xy * uInvSize;
  vec4 sum = texture(tMap, uv);
  float total = 1.0;
  for (int i = 1; i <= ${MAX_TAPS}; i++) {
    if (i > uTaps) break;
    float w = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    sum += (tap(uv + uDir * float(i)) + tap(uv - uDir * float(i))) * w;
    total += 2.0 * w;
  }
  fragColor = sum / total * uGain;
}`;

/** 效果的上限（设计单位、强度） */
export const EFFECT_LIMITS = Object.freeze({ radius: 512, glow: 8, defaultGlowRadius: 24, shadowDistance: 1000, defaultShadowRadius: 12 });

/** 0xRRGGBB（sRGB）→ 0–1 的分量；linear 时换成线性 */
function rgbOf(v: unknown, fallback: number, linear: boolean): [number, number, number] {
  const n = typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : fallback;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((b) => b / 255);
  const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return [linear ? lin(c[0]!) : c[0]!, linear ? lin(c[1]!) : c[1]!, linear ? lin(c[2]!) : c[2]!];
}

/** 每个缓冲像素的字节数（诊断里换算显存用） */
const BYTES_PER_PIXEL = 12;

/** 阴影贴图按字节折成的缓冲像素（计入 maxPixels） */
export const SHADOW_PIXELS = Math.ceil((SHADOW_MAP_SIZE * SHADOW_MAP_SIZE * SHADOW_BYTES_PER_PIXEL) / BYTES_PER_PIXEL);

interface Node {
  readonly handle: Composition;
  readonly width: number;
  readonly height: number;
  readonly scene: Scene;
  camera: Camera;
  /** create({ lighting: true }) 的灯；其他合成为 null */
  readonly light: LightState | null;
  /** setLook 的画面设置；没调过时为 null */
  look: LookState | null;
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  /** 显示用的材质（引擎自己的引用：模板换掉 mesh.material 也不影响这里） */
  readonly material: ShaderMaterial;
  rt: WebGLRenderTarget | null;
  /**
   * 显示材质这一轮采样的缓冲。只经由冻结的 uniforms 的 getter 交给渲染器；这个子帧的主场景画完或出错后立即清掉，
   * 合成出错时也清掉，所以 update 里读到的总是 null
   */
  bound: Texture | null;
  backdrop: FramebufferTexture | null;
  mode: number;
  /** 显示时的整体不透明度 */
  shownOpacity: number;
  /** 效果（钳过）：模糊半径、发光强度、发光半径，设计单位 */
  blur: number;
  glow: number;
  glowRadius: number;
  /** 效果用的同尺寸缓冲：模糊第一遍的结果 */
  scratch: WebGLRenderTarget | null;
  /** 调色：(亮度, 对比度, 色相弧度, 饱和度) 与 (着色 sRGB, 强度)；colorOn 为 0 时不调 */
  adjust: [number, number, number, number];
  tint: [number, number, number, number];
  colorOn: number;
  /** 投影：(线性颜色, 不透明度)、偏移（设计单位）、模糊半径；模糊后的 alpha 放在 shade 里 */
  shadow: [number, number, number, number];
  shadowOffset: [number, number];
  shadowRadius: number;
  shade: WebGLRenderTarget | null;
  /** 这一轮显示时取投影的缓冲（同 bound，只在主场景画的时候有） */
  shadowBound: Texture | null;
  /** 显示材质读的偏移（uv） */
  shadowShift: [number, number];
  opacity: number;
  matte: Node | null;
  matteInvert: boolean;
  disposed: boolean;
  /** 最后一次画它的渲染轮次 */
  stamp: number;
  /** 正在画它（检查环） */
  onStack: boolean;
  /** 这一轮画它时从它这一层往下用到的层数（含它自己、它的子合成和遮罩源），缓存命中时据此检查深度 */
  levels: number;
  /** 是某个合成的遮罩源（这一轮不显示） */
  isSource: boolean;
  /** 依赖检查用：这一轮 object 所在的合成（场景里直接或间接包含它的那个），没有则为 null */
  container: Node | null;
  /** 放在它场景里的合成（checkCycles 每个子帧重算） */
  readonly inner: Node[];
  /** 依赖检查用：0 未访问、1 正在访问、2 已确认无环 */
  mark: 0 | 1 | 2;
}

const BLENDS: Record<CompositionBlend, [BlendingSrcFactor, BlendingDstFactor, number?]> = {
  normal: [OneFactor, OneMinusSrcAlphaFactor],
  add: [OneFactor, OneFactor],
  multiply: [DstColorFactor, OneMinusSrcAlphaFactor],
  screen: [OneMinusDstColorFactor, OneFactor],
  overlay: [OneFactor, OneMinusSrcAlphaFactor, 1],
  softLight: [OneFactor, OneMinusSrcAlphaFactor, 2],
  difference: [OneFactor, OneMinusSrcAlphaFactor, 3],
};

function fullscreenTriangle(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

/** 释放场景里的几何体和材质（同引擎的 disposeScene；贴图归引擎缓存或模板） */
/** 自己会画出东西的对象（不是组） */
function drawable(o: Object3D): boolean {
  const kind = o as { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isSprite?: boolean };
  return !!(kind.isMesh || kind.isLine || kind.isPoints || kind.isSprite);
}

function disposeContents(scene: Scene): void {
  scene.traverse((obj) => {
    const mesh = obj as Partial<Mesh>;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) for (const m of material) m.dispose();
    else material?.dispose();
  });
  scene.clear();
}

/** 开着光影时由它画带灯光的合成（shaders/world.ts） */
export interface CompositionShader {
  /** 时刻 t 会不会接管 */
  takes(t: number): boolean;
  /** 画一遍；false 是没画成，照常画。beforeOverlay 在画光影不管的东西之前调用 */
  draw(target: WebGLRenderTarget, scene: Scene, camera: Camera, t: number, points: readonly Vector4[], beforeOverlay: () => void): false | 'sky' | 'noSky';
}

export class Compositor {
  private readonly nodes: Node[] = [];
  private readonly byMesh = new WeakMap<Object3D, Node>();
  private readonly byScene = new WeakMap<Object3D, Node>();
  private readonly byHandle = new WeakMap<object, Node>();
  private pass = 0;
  private shadowPass = false;
  private allocated = 0;
  // 每种父缓冲尺寸只留一张快照，各层绘制前覆写；同一子帧不重复分配。
  private readonly backdrops = new Map<string, { texture: FramebufferTexture; pixels: number; stamp: number }>();
  private area = 0;
  /** 第一个带灯光的合成建出来时才有 */
  private rig: LightRig | null = null;
  /** 全部带灯光的合成共用的阴影贴图；这一轮没人用就放掉 */
  private shadow: { rt: WebGLRenderTarget; stamp: number } | null = null;
  /** 点光源的阴影贴图，每盏一行；只增不减，没人用了一起放掉 */
  private readonly cubes: Record<'point' | 'area', { rt: WebGLRenderTarget; rows: number; pixels: number; stamp: number } | null> = { point: null, area: null };
  /** 天空、雾、景深这些的缓冲，画完一个合成就能给下一个用 */
  private looks: { rig: LookRig; stamp: number } | null = null;
  /** 半透明分几遍画时累加用的缓冲，同尺寸的合成共用 */
  private sum: { rt: WebGLRenderTarget; pixels: number; stamp: number } | null = null;
  /** 正在做高质量渲染（docs/path-tracing.md）时才有：抄场景，或者把追踪好的画面放回来 */
  tracing: TraceSession | null = null;
  private readonly placeMaterial: RawShaderMaterial;
  private subframe = 0;
  private subframes = 1;
  private readonly maxTexture: number;

  private readonly bakeScene = new Scene();
  private readonly bakeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly bake: RawShaderMaterial;
  private readonly bakeMesh: Mesh;
  private readonly blurMaterial: RawShaderMaterial;
  private readonly sumMaterial: RawShaderMaterial;
  private readonly effectScene = new Scene();
  private readonly effectMesh: Mesh;
  /** 当前一轮的时刻（诊断用） */
  private t = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly target: CompositorTarget,
    private readonly stage: Readonly<StageInfo>,
    /** setup 结束后不再允许创建 */
    private readonly canCreate: () => boolean,
    private readonly shader?: CompositionShader,
  ) {
    const gl = renderer.getContext();
    this.maxTexture = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
    this.bake = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BAKE_VERTEX,
      fragmentShader: BAKE_FRAGMENT,
      uniforms: { tMatte: { value: null }, uInvSize: { value: [1, 1] }, uOpacity: { value: 1 }, uInvert: { value: false } },
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: ZeroFactor,
      blendDst: SrcAlphaFactor,
      blendEquationAlpha: AddEquation,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: SrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.bakeMesh = new Mesh(fullscreenTriangle(), this.bake);
    this.bakeMesh.frustumCulled = false;
    this.bakeScene.add(this.bakeMesh);
    this.blurMaterial = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BAKE_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      uniforms: { tMap: { value: null }, uInvSize: { value: [1, 1] }, uDir: { value: [0, 0] }, uTaps: { value: 0 }, uSigma: { value: 1 }, uGain: { value: 1 } },
      // 发光那一遍改成 CustomBlending：按预乘 alpha 相加
      blending: NoBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendEquationAlpha: AddEquation,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.sumMaterial = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BAKE_VERTEX,
      fragmentShader: SUM_FRAGMENT,
      uniforms: { tMap: { value: null }, uWeight: { value: 1 } },
      blending: NoBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendEquationAlpha: AddEquation,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    this.placeMaterial = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BAKE_VERTEX,
      fragmentShader: PLACE_FRAGMENT,
      uniforms: { tMap: { value: null }, uInvSize: { value: [1, 1] } },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.effectMesh = new Mesh(fullscreenTriangle(), this.blurMaterial);
    this.effectMesh.frustumCulled = false;
    this.effectScene.add(this.effectMesh);
  }

  /** 给 ctx 的接口 */
  api(): CompositionApi {
    return Object.freeze({ limits: COMPOSITION_LIMITS, create: (opts?: CompositionOptions) => this.create(opts) });
  }

  /** 全部合成的面积是舞台的几倍 */
  get coverage(): number {
    return this.area;
  }

  get count(): number {
    return this.nodes.length;
  }

  /** 每个合成显示用的平面和它自己的场景（在画面上找像素用，paint.ts） */
  surfaces(): { mesh: Object3D; scene: Scene; camera: Camera }[] {
    return this.nodes.map(({ mesh, scene, camera }) => ({ mesh, scene, camera }));
  }

  /** 指定场景的原始通道：不走天空、雾、调色或外层效果。和完整画面一样分遍处理淡入淡出。 */
  renderPass(target: WebGLRenderTarget, request: RenderPassRequest, t: number, subframe: number, subframes: number): void {
    const stages = this.nodes.filter((n) => n.light && n.scene.userData.allayPassScene === request.scene);
    const rig = this.rig;
    if (!rig || stages.length !== 1) throw new Error('render pass: no unique 3D scene');
    const n = stages[0]!;
    const objects = passObjects(n.scene, request);
    if (!n.mesh.visible || n.opacity === 0) return;
    this.t = t;
    this.pass++;
    rig.patchScene(n.scene);
    const passes = fadePasses(sceneOpacities(n.scene, fadeLimit(subframes)), subframe, subframes);
    const rt = passes.length === 1 && n.opacity === 1 ? target : this.targetFor(n);
    try {
      for (const [i, fade] of passes.entries()) {
        rig.setFade(fade);
        if (rt !== target) {
          this.renderer.setRenderTarget(rt);
          this.renderer.clear(true, true, false);
        }
        drawScenePass(this.renderer, n, rig, request, objects);
        if (rt !== target) this.addTo(target, rt, fade.weight * n.opacity, i > 0);
      }
    } finally {
      rig.reset();
    }
  }

  private create(opts: CompositionOptions = {}): Composition {
    if (!this.canCreate()) throw new Error('ctx.compositions.create() may only be called during setup()');
    if (typeof opts !== 'object' || opts === null) throw new TypeError('composition options must be an object');
    const L = COMPOSITION_LIMITS;
    const stage = this.stage;
    const side = (v: unknown, stageSide: number, name: string): number => {
      if (v === undefined) return stageSide;
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new TypeError(`composition ${name} must be a positive number`);
      if (v > stageSide * L.maxSide) throw new RangeError(`composition ${name} ${v} exceeds ${L.maxSide} × the stage ${name} (${stageSide})`);
      return v;
    };
    const width = side(opts.width, stage.width, 'width');
    const height = side(opts.height, stage.height, 'height');
    if (this.nodes.length >= L.maxCount) throw new RangeError(`too many compositions (at most ${L.maxCount})`);
    const area = (width * height) / (stage.width * stage.height);
    if (this.area + area > L.maxArea + 1e-9) throw new RangeError(`compositions would cover ${(this.area + area).toFixed(2)} × the stage area (at most ${L.maxArea})`);
    if (opts.lighting !== undefined && typeof opts.lighting !== 'boolean') throw new TypeError('composition lighting must be a boolean');
    const light = opts.lighting === true ? new LightState() : null;
    if (light) this.rig ??= new LightRig();
    const local: StageInfo = { ...stage, width, height, aspect: width / height };
    const cam = opts.camera;
    let camera: Camera;
    if (cam === undefined || cam === 'ortho') camera = createDefaultCamera(local);
    else if (typeof cam === 'object' && cam !== null && typeof cam.fov === 'number' && Number.isFinite(cam.fov)) camera = createStageCamera(local, cam.fov);
    else throw new TypeError("composition camera must be 'ortho' or { fov }");

    const material = new ShaderMaterial({
      vertexShader: DISPLAY_VERTEX,
      fragmentShader: DISPLAY_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendEquationAlpha: AddEquation,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    material.premultipliedAlpha = true;
    // uniforms 冻结、值只经 getter 读：模板既不能换掉条目（例如换成带 setter 的对象截下贴图），也读不到这一轮之外的缓冲
    material.uniforms = Object.freeze({
      tBackdrop: Object.freeze({ get value() { return node.backdrop; } }),
      uMode: Object.freeze({ get value() { return node.mode; } }),
      uColorOn: Object.freeze({ get value() { return node.colorOn; } }),
      uAdjust: Object.freeze({ get value() { return node.adjust; } }),
      uTint: Object.freeze({ get value() { return node.tint; } }),
      uShadowOn: Object.freeze({ get value() { return node.shadowBound ? 1 : 0; } }),
      tShadow: Object.freeze({ get value() { return node.shadowBound; } }),
      uShadow: Object.freeze({ get value() { return node.shadow; } }),
      uShadowShift: Object.freeze({ get value() { return node.shadowShift; } }),
      tMap: Object.freeze({
        get value() {
          return node.bound;
        },
      }),
      uOpacity: Object.freeze({
        get value() {
          return node.shownOpacity;
        },
      }),
    }) as ShaderMaterial['uniforms'];
    // 这一轮画了它才显示：没画到的合成（不可见、不透明度为 0、遮罩源）不会采样到上一帧留下的缓冲
    material.visible = false;
    const mesh = new Mesh(new PlaneGeometry(width, height), material);
    material.onBeforeRender = (renderer) => {
      if (node.backdrop && renderer === this.renderer && !this.shadowPass) renderer.copyFramebufferToTexture(node.backdrop);
    };
    const scene = new Scene();
    const byHandle = this.byHandle;
    const release = (n: Node) => this.release(n);
    const live = (): Node => {
      if (node.disposed) throw new Error('composition has been disposed');
      return node;
    };
    const handle: Composition = Object.freeze({
      width,
      height,
      scene,
      get camera() {
        return node.camera;
      },
      setCamera(next: Camera) {
        if (!(next instanceof Camera)) throw new TypeError('setCamera() expects a THREE.Camera');
        live().camera = next;
      },
      object: mesh,
      setOpacity(opacity: number) {
        live().opacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 0;
      },
      setBlend(mode: CompositionBlend) {
        const f = Object.hasOwn(BLENDS, mode) ? BLENDS[mode] : undefined;
        if (!f) throw new RangeError(`unknown composition blend ${String(mode)}`);
        live();
        node.mode = f[2] ?? 0;
        material.blendSrc = f[0];
        material.blendDst = f[1];
      },
      setMatte(source: Composition | null, mode: MatteMode = 'alpha') {
        live();
        if (mode !== 'alpha' && mode !== 'alphaInverted') throw new RangeError(`unknown matte mode ${String(mode)}`);
        if (source === null) {
          node.matte = null;
          return;
        }
        const m = byHandle.get(source as object);
        if (!m) throw new TypeError('setMatte() expects a composition from ctx.compositions.create()');
        if (m.disposed) throw new Error('matte composition has been disposed');
        node.matte = m;
        node.matteInvert = mode === 'alphaInverted';
      },
      setEffects(effects: CompositionEffects) {
        live();
        if (typeof effects !== 'object' || effects === null) throw new TypeError('setEffects() expects an object');
        const clamp = (v: unknown, max: number, fallback: number, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
        node.blur = clamp(effects.blur, EFFECT_LIMITS.radius, 0);
        node.glow = clamp(effects.glow, EFFECT_LIMITS.glow, 0);
        node.glowRadius = clamp(effects.glowRadius, EFFECT_LIMITS.radius, EFFECT_LIMITS.defaultGlowRadius);
        const a = node.adjust;
        a[0] = clamp(effects.brightness, 1, 0, -1);
        a[1] = clamp(effects.contrast, 1, 0, -1);
        a[2] = (clamp(effects.hue, 180, 0, -180) * Math.PI) / 180;
        a[3] = clamp(effects.saturation, 1, 0, -1);
        const tint = rgbOf(effects.tintColor, 0xffffff, false);
        node.tint[0] = tint[0];
        node.tint[1] = tint[1];
        node.tint[2] = tint[2];
        node.tint[3] = clamp(effects.tint, 1, 0);
        node.colorOn = a[0] !== 0 || a[1] !== 0 || a[2] !== 0 || a[3] !== 0 || node.tint[3] !== 0 ? 1 : 0;
        const shade = rgbOf(effects.shadowColor, 0x000000, true);
        node.shadow[0] = shade[0];
        node.shadow[1] = shade[1];
        node.shadow[2] = shade[2];
        node.shadow[3] = clamp(effects.shadow, 1, 0);
        const d = EFFECT_LIMITS.shadowDistance;
        node.shadowOffset[0] = clamp(effects.shadowX, d, 0, -d);
        node.shadowOffset[1] = clamp(effects.shadowY, d, 0, -d);
        node.shadowShift[0] = node.shadowOffset[0] / width;
        node.shadowShift[1] = node.shadowOffset[1] / height;
        node.shadowRadius = clamp(effects.shadowRadius, EFFECT_LIMITS.radius, EFFECT_LIMITS.defaultShadowRadius);
      },
      setLighting(lighting: CompositionLighting | null) {
        live();
        if (!light) throw new Error('setLighting() needs a composition created with { lighting: true }');
        light.set(lighting);
      },
      setSurface(object: Object3D, surface: CompositionSurface) {
        live();
        if (!light) throw new Error('setSurface() needs a composition created with { lighting: true }');
        if (typeof surface !== 'object' || surface === null) throw new TypeError('setSurface() expects an object');
        setSurface(object, surface);
      },
      setLook(look: CompositionLook | null) {
        live();
        if (!light) throw new Error('setLook() needs a composition created with { lighting: true }');
        if (look !== null || node.look) (node.look ??= new LookState()).set(look);
      },
      dispose() {
        release(node);
      },
    });
    const node: Node = {
      handle,
      width,
      height,
      scene,
      camera,
      light,
      look: null,
      mesh,
      material,
      rt: null,
      bound: null,
      backdrop: null,
      mode: 0,
      shownOpacity: 1,
      blur: 0,
      glow: 0,
      glowRadius: EFFECT_LIMITS.defaultGlowRadius,
      scratch: null,
      adjust: [0, 0, 0, 0],
      tint: [1, 1, 1, 0],
      colorOn: 0,
      shadow: [0, 0, 0, 0],
      shadowOffset: [0, 0],
      shadowRadius: EFFECT_LIMITS.defaultShadowRadius,
      shade: null,
      shadowBound: null,
      shadowShift: [0, 0],
      opacity: 1,
      matte: null,
      matteInvert: false,
      disposed: false,
      stamp: 0,
      onStack: false,
      levels: 0,
      isSource: false,
      container: null,
      inner: [],
      mark: 0,
    };
    this.nodes.push(node);
    this.area += area;
    this.byMesh.set(mesh, node);
    this.byScene.set(node.scene, node);
    this.byHandle.set(handle, node);
    return handle;
  }

  /** 每个合成在给定输出（超采样后）下的缓冲尺寸 */
  private sizeOf(node: Node, width: number, height: number, scale: number): [number, number] {
    return [Math.max(1, Math.round((node.width * width * scale) / this.stage.width)), Math.max(1, Math.round((node.height * height * scale) / this.stage.height))];
  }

  /** 全部合成同时画时在这个输出尺寸下要的缓冲像素（装载时的估算） */
  pixelsAt(width: number, height: number, scale: number): number {
    let sum = 0;
    const sizes = new Set<string>();
    for (const n of this.nodes) {
      const [w, h] = this.sizeOf(n, width, height, scale);
      sum += w * h;
      if (n.mode) {
        let scene: Object3D | null = n.mesh.parent;
        while (scene?.parent) scene = scene.parent;
        const parent = this.nodes.find((other) => other.scene === scene);
        const [bw, bh] = parent ? this.sizeOf(parent, width, height, scale) : [width * scale, height * scale];
        const key = `${bw}x${bh}`;
        if (!sizes.has(key)) sum += bw * bh;
        sizes.add(key);
      }
    }
    return sum;
  }

  /** 编译合成场景里的着色器（装载时） */
  compile(compileScene: (scene: Scene, camera: Camera) => void): void {
    for (const n of this.nodes) {
      if (n.light) this.rig!.patchScene(n.scene);
      compileScene(n.scene, n.camera);
    }
  }

  /**
   * 一个子帧：update(t) 之后、画主场景之前调用。画 root 里（以及合成里）可见的合成和它们的遮罩源，先画里层。
   * 抛 CompositionError 时主场景不会被画（引擎转成 update 诊断）。
   */
  render(root: Scene, t: number, subframe = 0, subframes = 1): void {
    const nodes = this.nodes;
    if (nodes.length === 0) return;
    this.t = t;
    this.pass++;
    this.subframe = subframe;
    this.subframes = subframes;
    this.unbind();
    for (let i = 0; i < nodes.length; i++) nodes[i]!.isSource = false;
    for (let i = 0; i < nodes.length; i++) {
      const m = nodes[i]!.matte;
      if (m) m.isSource = true;
    }
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      this.checkCycles();
      this.walk(root, 0);
      this.freeUnusedBackdrops();
      this.freeStale();
    } catch (error) {
      // 出错的这一帧不画主场景；已经画好的合成（含外层还没画完的）也不再留着贴图引用
      this.unbind();
      throw error;
    } finally {
      for (let i = 0; i < nodes.length; i++) nodes[i]!.onStack = false;
      this.renderer.setRenderTarget(null);
      this.renderer.autoClear = autoClear;
    }
  }

  /**
   * 清掉全部显示材质的贴图引用并隐藏它们。引擎在每个子帧的主场景画完或出错后（FramePipeline 的 afterScene，
   * 包括最后一个子帧）和实例的 dispose 之前调用，render 开始和出错时也调用，所以模板代码运行时读不到任何合成缓冲
   */
  unbind(): void {
    const nodes = this.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]!;
      n.bound = null;
      n.backdrop = null;
      n.shadowBound = null;
      n.material.visible = false;
    }
  }

  /**
   * 按 update(t) 结束时的遮罩关系和包含关系检查环，与可见性、不透明度、是否画得到无关：自遮罩、A↔B 互为遮罩、
   * 遮罩源的场景里有以它为遮罩的合成、互相包含都报 composition-cycle。update 里切换来源的中间态不检查
   */
  private checkCycles(): void {
    const nodes = this.nodes;
    for (let i = 0; i < nodes.length; i++) nodes[i]!.inner.length = 0;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]!;
      n.mark = 0;
      n.container = null;
      // 沿父链找到所在的场景；那个场景属于某个合成时，那个合成依赖它
      let p: Object3D | null = n.mesh.parent;
      while (p && p.parent) p = p.parent;
      const box = p ? this.byScene.get(p) : undefined;
      if (box && !box.disposed) {
        n.container = box;
        box.inner.push(n);
      }
    }
    for (let i = 0; i < nodes.length; i++) if (nodes[i]!.mark === 0) this.visit(nodes[i]!);
  }

  /** 依赖边：合成 → 它的遮罩源，合成 → 它场景里的合成（inner） */
  private visit(n: Node): void {
    n.mark = 1;
    const m = n.matte;
    if (m) this.follow(m);
    for (let i = 0; i < n.inner.length; i++) this.follow(n.inner[i]!);
    n.mark = 2;
  }

  private follow(next: Node): void {
    if (next.mark === 1) throw new CompositionError('composition-cycle', `composition contains or mattes itself (directly or through other compositions) at t = ${this.t}`);
    if (next.mark === 0) this.visit(next);
  }

  /** 画 object 子树里要显示的合成，返回其中最大的层数（没有合成时为 0） */
  private walk(object: Object3D, depth: number): number {
    if (!object.visible) return 0;
    let levels = 0;
    const n = this.byMesh.get(object);
    // 遮罩源不显示：它只经由 setMatte 的链接被画
    if (n && !n.isSource && n.opacity > 0) {
      levels = this.draw(n, depth + 1);
      n.bound = n.rt!.texture;
      n.shadowBound = n.shadow[3] > 0 ? (n.shade ?? n.rt!).texture : null;
      if (n.mode) n.backdrop = this.backdropFor(n);
      n.shownOpacity = n.opacity;
      n.material.visible = true;
    }
    const children = object.children;
    for (let i = 0; i < children.length; i++) levels = Math.max(levels, this.walk(children[i]!, depth));
    return levels;
  }

  private checkDepth(level: number): void {
    if (level > COMPOSITION_LIMITS.maxDepth) throw new CompositionError('composition-depth', `compositions nested deeper than ${COMPOSITION_LIMITS.maxDepth} levels at t = ${this.t}`);
  }

  /**
   * 在第 depth 层画 n，返回从这一层往下用到的层数。这一轮已经画过（共用的遮罩源）时不再画，但仍按缓存的层数
   * 检查这一次引用的深度：报不报 composition-depth 与先从浅层还是深层引用它无关
   */
  private draw(n: Node, depth: number): number {
    if (n.stamp === this.pass) {
      this.checkDepth(depth + n.levels - 1);
      return n.levels;
    }
    if (n.onStack) throw new CompositionError('composition-cycle', `composition contains itself (directly or through a matte) at t = ${this.t}`);
    this.checkDepth(depth);
    n.onStack = true;
    let levels = 1 + this.walk(n.scene, depth);
    const matte = n.matte;
    // 遮罩源和使用者同一层
    if (matte) levels = Math.max(levels, this.draw(matte, depth));
    const rt = this.targetFor(n);
    const renderer = this.renderer;
    const shaded = n.light && this.shader?.takes(this.t) ? this.shade(n, n.light, rt) : false;
    if (n.light && !shaded) this.light(n, n.light);
    const trace = n.light?.on ? this.tracing : null;
    if (shaded) trace?.shaded();
    const picture = trace?.picture(n) ?? null;
    if (picture) this.rig!.setFade(fadePasses([], 0, 1)[0]!);
    const passes = n.light && !shaded && !picture ? fadePasses(sceneOpacities(n.scene, fadeLimit(this.subframes)), this.subframe, this.subframes) : null;
    const sum = passes && passes.length > 1 ? this.sumFor(n, rt) : null;
    try {
      for (let i = 0; !shaded && i < (passes?.length ?? 1); i++) {
        if (passes) this.rig!.setFade(passes[i]!);
        const look = n.look?.on ? n.look : null;
        // 追踪好的画面里已经有世界的倒影，没有追踪的东西（特效、文字、图片）要另外补
        const extra = !!picture && !!look?.reflect && this.hasUntraced(n);
        const mirrored = !!look?.reflect && this.lookRig().drawMirror(rt, n.camera, look, (camera) => renderer.render(n.scene, camera), extra ? (camera) => this.drawPart(n, true, true, camera) : null);
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);
        const lined = look && (look.lines > 0 || look.bevel > 0) ? look : null;
        // 倒角和描边画在世界上面、文字和图片下面
        const line = lined && (() => {
          const rig = this.lookRig();
          rig.drawFaces(rt, () => this.rig!.drawLineIds(n.scene, () => this.drawPart(n, true, false)));
          if (lined.bevel > 0) rig.drawBevel(rt, n.camera, lined, rt.width / n.width, picture !== null, this.rig!.values());
          if (lined.lines > 0) rig.drawLines(rt, n.camera, lined, rt.width / n.width, picture !== null);
        });
        if (picture) {
          // 颜色马上要换成追踪的，这一遍只为了深度：没追踪的东西不能先画，不然半透明的特效叠上去时，后面几层会被自己前面的挡掉
          this.drawPart(n, true, false);
          // 补的倒影要在特效叠上去之前加：晚了会改到特效自己的像素
          this.place(n, rt, picture, extra ? () => this.lookRig().applyMirror(rt, rt.depthTexture!, n.camera, look!, n.light, 'added') : null, line);
        } else if (line) {
          this.drawPart(n, true, n.scene.background !== null);
          line();
          renderer.setRenderTarget(rt);
          this.drawPart(n, false, false);
        } else renderer.render(n.scene, n.camera);
        if (mirrored) this.lookRig().applyMirror(rt, rt.depthTexture!, n.camera, look!, n.light, picture !== null);
        if (look) this.lookRig().render(rt, rt.depthTexture!, n.camera, look, n.light, rt.width / n.width, this.rig!.sun, false, picture !== null, look.shafts > 0 ? this.rig!.values() : null);
        if (sum) this.addTo(sum, rt, passes![i]!.weight, i > 0);
      }
      if (sum) this.addTo(rt, sum, 1, false);
      if (trace && !picture && !shaded) this.capture(n, n.light!, rt, trace);
    } finally {
      if (n.light) this.rig!.reset();
    }
    if (matte) {
      const mrt = matte.rt!;
      const u = this.bake.uniforms;
      u.tMatte!.value = mrt.texture;
      const inv = u.uInvSize!.value as number[];
      inv[0] = 1 / rt.width;
      inv[1] = 1 / rt.height;
      u.uOpacity!.value = matte.opacity;
      u.uInvert!.value = n.matteInvert;
      renderer.render(this.bakeScene, this.bakeCamera);
    }
    if (n.blur > 0 || n.glow > 0 || this.blursShadow(n)) this.applyEffects(n, rt);
    else this.freeScratch(n); // 关掉效果后立即还回额外缓冲，不占显存上限
    n.onStack = false;
    n.levels = levels;
    n.stamp = this.pass;
    return levels;
  }

  private capture(n: Node, light: LightState, rt: WebGLRenderTarget, trace: TraceSession): void {
    const scale = this.target.supersample;
    const px = (v: number) => Math.max(1, Math.round(v / scale));
    trace.capture(n, {
      scene: n.scene, camera: n.camera, light, look: n.look, width: px(rt.width), height: px(rt.height), unit: rt.width / scale / n.width,
      readSky: (look, width, height, around) => this.lookRig().readSky(n.camera, look, light, width, height, around),
    });
  }

  /** 有没有要画、又不参加追踪的东西 */
  private hasUntraced(n: Node): boolean {
    let found = false;
    n.scene.traverseVisible((o) => { found ||= drawable(o) && !(o instanceof Mesh && isTraced(o)); });
    return found;
  }

  /** 只画世界里的东西（登记过灯光的，路径追踪也认它们），或者只画其余的：文字、图片、嵌套的合成 */
  private drawPart(n: Node, world: boolean, withBackground: boolean, camera = n.camera): void {
    const masks: [Object3D, number][] = [];
    const background = n.scene.background;
    try {
      n.scene.traverse((o) => {
        if (!drawable(o) || (o instanceof Mesh && isTraced(o)) === world) return;
        masks.push([o, o.layers.mask]);
        o.layers.mask = 0;
      });
      if (!withBackground) n.scene.background = null;
      this.renderer.render(n.scene, camera);
    } finally {
      for (const [o, mask] of masks) o.layers.mask = mask;
      n.scene.background = background;
    }
  }

  /** 把追踪好的颜色盖上去（深度留着），再叠上没有追踪的东西：文字、图片、嵌套的合成 */
  private place(n: Node, rt: WebGLRenderTarget, picture: Texture, reflect: (() => void) | null, line: (() => void) | null): void {
    const u = this.placeMaterial.uniforms;
    u.tMap!.value = picture;
    u.uInvSize!.value = [1 / rt.width, 1 / rt.height];
    this.effectMesh.material = this.placeMaterial;
    try {
      this.renderer.setRenderTarget(rt);
      this.renderer.render(this.effectScene, this.bakeCamera);
      reflect?.();
      line?.();
      this.renderer.setRenderTarget(rt);
      this.drawPart(n, false, false);
    } finally {
      u.tMap!.value = null;
      this.effectMesh.material = this.blurMaterial;
    }
  }

  /**
   * 光影接管这个合成：只画一遍，不画阴影贴图，也不分遍取舍半透明（光影自己用点阵）。画面处理里光影包自己有的跳过（look.ts）。
   * 没有世界物体或光影出错时返回 false，由 draw 从头照常画
   */
  private shade(n: Node, state: LightState, rt: WebGLRenderTarget): boolean {
    const rig = this.rig!;
    const renderer = this.renderer;
    try {
      rig.patchScene(n.scene);
      n.camera.updateMatrixWorld();
      rig.apply(state, n.camera);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      const sky = this.shader!.draw(rt, n.scene, n.camera, this.t, state.point.slice(0, state.pointCount), rig.depthOnly());
      if (sky && n.look?.on) this.lookRig().render(rt, rt.depthTexture!, n.camera, n.look, state, rt.width / n.width, null, sky);
      return sky !== false;
    } finally {
      rig.reset();
    }
  }

  /** 画一个带灯光的合成之前：改新放进来的材质、设好灯，要投影子时先画阴影贴图 */
  private light(n: Node, state: LightState): void {
    const rig = this.rig!;
    rig.patchScene(n.scene);
    n.camera.updateMatrixWorld();
    const camera = rig.apply(state, n.camera, n.look);
    if (state.on && state.pointShadows > 0) {
      const { map, rows } = this.cubeShadows(n, 'point', state.pointShadows, (i, face) => rig.pointCamera(state, i, face));
      rig.endPointShadow(state, map, rows);
    }
    if (state.on && state.areaShadows > 0) {
      const { map, rows } = this.cubeShadows(n, 'area', state.areaShadows, (i, face) => rig.areaCamera(state, i, face));
      rig.endAreaShadow(state, map, rows);
    }
    if (!camera) return;
    if (!this.shadow) {
      this.reserve(SHADOW_PIXELS, n);
      this.shadow = { rt: createShadowTarget(), stamp: this.pass };
      this.allocated += SHADOW_PIXELS;
    }
    const { rt } = this.shadow;
    this.shadow.stamp = this.pass;
    const renderer = this.renderer;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    rig.beginShadow();
    this.shadowPass = true;
    try {
      renderer.render(n.scene, camera);
    } catch (error) {
      rig.reset();
      throw error;
    } finally {
      this.shadowPass = false;
    }
    rig.endShadow(state, rt.depthTexture!);
  }

  /** 每盏投影子的灯画六个面，都在一张贴图里：点光源和聚光灯一张，面光一张 */
  private cubeShadows(n: Node, kind: 'point' | 'area', count: number, camera: (i: number, face: number) => Camera | null): { map: Texture; rows: number } {
    const rig = this.rig!;
    let shadow = this.cubes[kind];
    if (!shadow || shadow.rows < count) {
      this.freeCube(kind);
      const pixels = Math.ceil((pointShadowPixels(count) * SHADOW_BYTES_PER_PIXEL) / BYTES_PER_PIXEL);
      this.reserve(pixels, n);
      shadow = this.cubes[kind] = { rt: createShadowTarget(POINT_SHADOW_TILE * 6, POINT_SHADOW_TILE * count, kind === 'point'), rows: count, pixels, stamp: this.pass };
      this.allocated += pixels;
    }
    shadow.stamp = this.pass;
    const { rt } = shadow;
    const renderer = this.renderer;
    const T = POINT_SHADOW_TILE;
    rt.viewport.set(0, 0, rt.width, rt.height);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    rig.beginShadow();
    this.shadowPass = true;
    try {
      for (let i = 0; i < count; i++) {
        for (let face = 0; face < 6; face++) {
          const cam = camera(i, face);
          if (!cam) continue;
          rt.viewport.set(face * T, i * T, T, T);
          renderer.setRenderTarget(rt);
          renderer.render(n.scene, cam);
        }
      }
    } catch (error) {
      rig.reset();
      throw error;
    } finally {
      this.shadowPass = false;
    }
    return { map: rt.depthTexture!, rows: shadow.rows };
  }

  /** 把 from × weight 写进（add 时加进）to */
  private addTo(to: WebGLRenderTarget, from: WebGLRenderTarget, weight: number, add: boolean): void {
    const m = this.sumMaterial;
    m.uniforms.tMap!.value = from.texture;
    m.uniforms.uWeight!.value = weight;
    m.blending = add ? CustomBlending : NoBlending;
    this.effectMesh.material = m;
    this.renderer.setRenderTarget(to);
    try {
      this.renderer.render(this.effectScene, this.bakeCamera);
    } finally {
      m.uniforms.tMap!.value = null;
      this.effectMesh.material = this.blurMaterial;
    }
  }

  private sumFor(n: Node, rt: WebGLRenderTarget): WebGLRenderTarget {
    if (!this.sum || this.sum.rt.width !== rt.width || this.sum.rt.height !== rt.height) {
      this.freeSum();
      const pixels = Math.ceil((rt.width * rt.height * 8) / BYTES_PER_PIXEL);
      this.reserve(pixels, n);
      this.sum = { rt: this.newTarget(rt.width, rt.height, false), pixels, stamp: this.pass };
      this.allocated += pixels;
    }
    this.sum.stamp = this.pass;
    return this.sum.rt;
  }

  private freeSum(): void {
    if (!this.sum) return;
    this.allocated -= this.sum.pixels;
    this.sum.rt.dispose();
    this.sum = null;
  }

  private lookRig(): LookRig {
    const looks = (this.looks ??= {
      rig: new LookRig(this.renderer, { reserve: (pixels) => this.reserve(pixels, null), add: (pixels) => void (this.allocated += pixels) }),
      stamp: 0,
    });
    looks.stamp = this.pass;
    return looks.rig;
  }

  /** 放掉这一轮没人用的共用缓冲（阴影贴图、画面处理），和很久没画到的合成的缓冲。画面不受影响，再画到时重新分配 */
  private freeStale(): void {
    for (const n of this.nodes) if (n.rt && this.pass - n.stamp > IDLE_PASSES) this.freeTarget(n);
    if (this.shadow && this.shadow.stamp !== this.pass) this.freeShadow();
    for (const kind of ['point', 'area'] as const) if (this.cubes[kind] && this.cubes[kind].stamp !== this.pass) this.freeCube(kind);
    if (this.looks && this.looks.stamp !== this.pass) this.looks.rig.free();
    if (this.sum && this.sum.stamp !== this.pass) this.freeSum();
  }

  private freeCube(kind: 'point' | 'area'): void {
    const shadow = this.cubes[kind];
    if (!shadow) return;
    shadow.rt.depthTexture?.dispose();
    shadow.rt.dispose();
    this.allocated -= shadow.pixels;
    this.cubes[kind] = null;
  }

  private freeShadow(): void {
    if (!this.shadow) return;
    this.shadow.rt.depthTexture?.dispose();
    this.shadow.rt.dispose();
    this.shadow = null;
    this.allocated -= SHADOW_PIXELS;
  }

  /**
   * 模糊合成自己的缓冲：横向 rt → scratch，纵向 scratch → rt。半径是设计单位。
   * add 为真时第二遍乘 gain 后相加叠回 rt（发光），否则覆盖 rt（模糊）
   */
  private blurPasses(n: Node, rt: WebGLRenderTarget, radius: number, add: boolean, gain: number, out: WebGLRenderTarget = rt): void {
    const scratch = this.extra(n);
    const px = (radius * rt.width) / n.width;
    const sigma = Math.max(px / 2, 1e-3);
    // 采样点超过 MAX_TAPS 时加大间距（同样的半径在任何分辨率下都是同样的模糊程度）
    // 采样到 3σ（半径 = 2σ，所以是 1.5 倍半径）；只到 2σ 会截掉两侧的尾巴，模糊明显偏弱
    const wanted = Math.max(1, Math.ceil(px * 1.5));
    const spacing = Math.max(1, wanted / MAX_TAPS);
    const m = this.blurMaterial;
    const u = m.uniforms;
    u.uTaps!.value = Math.min(MAX_TAPS, wanted);
    u.uSigma!.value = sigma / spacing;
    const inv = u.uInvSize!.value as number[];
    inv[0] = 1 / rt.width;
    inv[1] = 1 / rt.height;
    const dir = u.uDir!.value as number[];
    const pass = (from: WebGLRenderTarget, to: WebGLRenderTarget, dx: number, dy: number, adding: boolean, g: number) => {
      u.tMap!.value = from.texture;
      u.uGain!.value = g;
      dir[0] = (dx * spacing) / rt.width;
      dir[1] = (dy * spacing) / rt.height;
      m.blending = adding ? CustomBlending : NoBlending;
      this.renderer.setRenderTarget(to);
      this.renderer.render(this.effectScene, this.bakeCamera);
    };
    pass(rt, scratch, 1, 0, false, 1);
    pass(scratch, out, 0, 1, add, add ? gain : 1);
    u.tMap!.value = null;
  }

  /** 投影要模糊（半径为 0 时显示材质直接取合成自己的缓冲，不另占缓冲） */
  private blursShadow(n: Node): boolean {
    return n.shadow[3] > 0 && n.shadowRadius > 0;
  }

  /** 在合成自己的缓冲上做效果：先模糊，再把按 glowRadius 模糊的画面乘强度加回去；投影按最终画面的 alpha 模糊进 shade */
  private applyEffects(n: Node, rt: WebGLRenderTarget): void {
    if (n.blur > 0) this.blurPasses(n, rt, n.blur, false, 1);
    if (n.glow > 0) this.blurPasses(n, rt, Math.max(n.glowRadius, 1e-3), true, n.glow);
    if (this.blursShadow(n)) this.blurPasses(n, rt, n.shadowRadius, false, 1, this.extra(n, 'shade'));
    else this.freeExtra(n, 'shade');
  }

  /** 效果用的额外缓冲，与合成自己的缓冲同尺寸，同样计入显存上限 */
  private extra(n: Node, slot: 'scratch' | 'shade' = 'scratch'): WebGLRenderTarget {
    const rt = n.rt!;
    const have = n[slot];
    if (have && have.width === rt.width && have.height === rt.height) return have;
    this.freeExtra(n, slot);
    const need = rt.width * rt.height;
    this.reserve(need, n);
    const next = this.newTarget(rt.width, rt.height, false);
    n[slot] = next;
    this.allocated += need;
    return next;
  }

  private freeExtra(n: Node, slot: 'scratch' | 'shade'): void {
    const have = n[slot];
    if (!have) return;
    this.allocated -= have.width * have.height;
    have.dispose();
    n[slot] = null;
    if (slot === 'shade') n.shadowBound = null;
  }

  private backdropFor(n: Node): FramebufferTexture {
    const { width, height } = this.target.size;
    const scale = this.target.supersample;
    const [w, h] = n.container ? this.sizeOf(n.container, width, height, scale) : [width * scale, height * scale];
    const key = `${w}x${h}`;
    let snapshot = this.backdrops.get(key);
    if (!snapshot) {
      const pixels = w * h;
      this.reserve(pixels, n);
      const texture = new FramebufferTexture(w, h);
      texture.type = HalfFloatType;
      snapshot = { texture, pixels, stamp: this.pass };
      this.backdrops.set(key, snapshot);
      this.allocated += pixels;
    }
    snapshot.stamp = this.pass;
    return snapshot.texture;
  }

  private freeUnusedBackdrops(all = false): void {
    for (const [key, snapshot] of this.backdrops) {
      if (!all && snapshot.stamp === this.pass) continue;
      snapshot.texture.dispose();
      this.allocated -= snapshot.pixels;
      this.backdrops.delete(key);
    }
  }

  /** 腾出 need 个缓冲像素：先放掉这一轮没画到的合成（except 除外），还不够就报 composition-memory */
  private reserve(need: number, except: Node | null): void {
    if (this.allocated + need > COMPOSITION_LIMITS.maxPixels) this.freeUnusedBackdrops();
    if (this.allocated + need > COMPOSITION_LIMITS.maxPixels) this.freeStale();
    const max = COMPOSITION_LIMITS.maxPixels;
    for (let i = 0; i < this.nodes.length && this.allocated + need > max; i++) {
      const other = this.nodes[i]!;
      if (other !== except && other.rt && other.stamp !== this.pass) this.freeTarget(other);
    }
    if (this.allocated + need > max) {
      const { width, height } = this.target.size;
      const mib = (p: number) => Math.round((p * BYTES_PER_PIXEL) / 1048576);
      throw new CompositionError(
        'composition-memory',
        `compositions drawn at t = ${this.t} need ${this.allocated + need} buffer pixels (${mib(this.allocated + need)} MiB) at ${width} × ${height}, more than the limit of ${max} (${mib(max)} MiB); draw fewer or smaller compositions at once or use a lower output resolution`,
      );
    }
  }

  /** depth 为 'texture' 时深度能当贴图读（画面处理要用），精度同普通的深度缓冲 */
  private newTarget(w: number, h: number, depth: boolean | 'texture'): WebGLRenderTarget {
    return new WebGLRenderTarget(w, h, {
      ...(depth === 'texture' ? { depthTexture: new DepthTexture(w, h, UnsignedIntType) } : {}),
      type: HalfFloatType,
      format: RGBAFormat,
      depthBuffer: depth !== false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
  }

  /**
   * 按当前主画面的密度给合成一个缓冲。显存按这一轮要画的合成算：不够时先放掉这一轮没画到的合成的缓冲，
   * 还不够就报 composition-memory（不降分辨率）。所以一帧报不报错只取决于这一帧画到哪些合成，与渲染顺序无关
   */
  private targetFor(n: Node): WebGLRenderTarget {
    const { width, height } = this.target.size;
    const [w, h] = this.sizeOf(n, width, height, this.target.supersample);
    const depth = n.look?.on === true;
    if (n.rt && n.rt.width === w && n.rt.height === h && !!n.rt.depthTexture === depth) return n.rt;
    if (w > this.maxTexture || h > this.maxTexture) {
      throw new CompositionError('composition-size', `a ${n.width} × ${n.height} composition needs a ${w} × ${h} buffer at this output, larger than the GPU limit ${this.maxTexture}`);
    }
    this.freeTarget(n);
    const need = w * h;
    this.reserve(need, null);
    const rt = this.newTarget(w, h, depth ? 'texture' : true);
    n.rt = rt;
    this.allocated += need;
    return rt;
  }

  private freeScratch(n: Node): void {
    this.freeExtra(n, 'scratch');
    this.freeExtra(n, 'shade');
  }

  private freeTarget(n: Node): void {
    this.freeScratch(n);
    if (!n.rt) return;
    this.allocated -= n.rt.width * n.rt.height;
    n.rt.depthTexture?.dispose();
    n.rt.dispose();
    n.rt = null;
    n.bound = null;
    n.backdrop = null;
    n.shadowBound = null;
    n.material.visible = false;
  }

  /** 诊断用：当前占用的缓冲像素 */
  get allocatedPixels(): number {
    return this.allocated;
  }

  private release(n: Node): void {
    if (n.disposed) return;
    n.disposed = true;
    this.freeTarget(n);
    n.mesh.removeFromParent();
    n.mesh.geometry.dispose();
    n.material.dispose();
    disposeContents(n.scene);
    for (const other of this.nodes) if (other.matte === n) other.matte = null;
    const i = this.nodes.indexOf(n);
    if (i >= 0) this.nodes.splice(i, 1);
    if (!this.nodes.some((node) => node.mode)) this.freeUnusedBackdrops(true);
    this.area = Math.max(0, this.area - (n.width * n.height) / (this.stage.width * this.stage.height));
  }

  /** 释放全部合成（实例销毁、setup 失败、引擎销毁） */
  dispose(): void {
    for (const n of [...this.nodes]) this.release(n);
    this.freeUnusedBackdrops(true);
    this.freeShadow();
    for (const kind of ['point', 'area'] as const) this.freeCube(kind);
    this.freeSum();
    this.looks?.rig.dispose();
    this.looks = null;
    this.bake.dispose();
    this.bakeMesh.geometry.dispose();
    this.blurMaterial.dispose();
    this.sumMaterial.dispose();
    this.placeMaterial.dispose();
    this.effectMesh.geometry.dispose();
  }
}
