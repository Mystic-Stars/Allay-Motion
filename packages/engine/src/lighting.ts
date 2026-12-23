// 离屏合成里的动态灯光（docs/02-engine.md 2.12.1）：ctx.compositions.create({ lighting: true }) 的场景里，
// 引擎做的方块、结构、物品、玩家和生物按环境光、平行光（可投影子）、点光源着色，整体不透明度按阈值丢片元（见 fadePasses）。
//
// 只有放进这种合成的材质才会被改（Compositor 在编译和画之前调 patchScene），别处的材质、着色器程序都和原来一样。
// 引擎里做材质的地方用 registerLit 登记；模板自己做的材质不登记，照原样画。
//
// 几何体没有法线：方块、结构、物品、实体都由平面拼成，片元着色器用世界坐标的屏幕导数求面法线（总是朝着观察者）。
import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  RedFormat,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  PerspectiveCamera,
  WebGLRenderTarget,
  type BufferAttribute,
  type Camera,
  type IUniform,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { CompositionLighting, CompositionSurface } from '@allay/template-sdk';

/** 一个合成里同时亮着的灯的上限（固定长度的统一变量数组） */
export const LIGHT_LIMITS = Object.freeze({ ambient: 8, directional: 4, point: 16, intensity: 64, shadowDistance: 100_000, pointShadows: 4 });
/** 阴影贴图的边长。全部合成共用一张：每个合成画之前先画它自己的阴影 */
export const SHADOW_MAP_SIZE = 4096;
/** 阴影贴图每个像素的字节数：32 位深度 + 8 位占位颜色 */
export const SHADOW_BYTES_PER_PIXEL = 5;
export const DEFAULT_SHADOW_DISTANCE = 4000;
/** 点光源的影子：每盏灯六个面，排成一行小格；用到几盏就有几行 */
export const POINT_SHADOW_TILE = 640;
export const pointShadowPixels = (lights: number): number => POINT_SHADOW_TILE * 6 * POINT_SHADOW_TILE * lights;

/** gloss：0–1，像盔甲、刀剑那样反光（要场景的 look.shine）。surface：受光；unlit：自发光层（眼睛），只跟着不透明度抖动；glint：附魔光效，按底下那层受光后的颜色加。luminance：有逐顶点的发光等级 */
export interface LitKind {
  kind: 'surface' | 'unlit' | 'glint';
  luminance?: boolean;
  gloss?: number;
}

const registry = new WeakMap<Material, LitKind>();
/** 逐方块、逐实例的不透明度：材质 → 这时候的全部取值 */
const partOpacities = new WeakMap<Material, (visit: (opacity: number) => boolean) => void>();
const surfaces = new WeakMap<Material, Vector2>();
/** 改过的材质原来的着色器修补：从它再做一份材质时（结构的逐方块变换）接在原来的后面，不叠两遍 */
const originals = new WeakMap<Material, { compile: Material['onBeforeCompile']; key: string }>();

/** 材质没被灯光改过时的着色器修补和程序键 */
export function originalCompile(material: Material): { compile: Material['onBeforeCompile']; key: string } {
  return originals.get(material) ?? { compile: material.onBeforeCompile, key: material.customProgramCacheKey() };
}

/** 登记一个引擎做的材质：放进带灯光的合成时按 kind 改着色器 */
export function registerLit<T extends Material>(material: T, kind: LitKind = { kind: 'surface' }): T {
  registry.set(material, kind);
  return material;
}

/** 登记一个材质里逐方块的不透明度（结构的 setBlock）。visit 返回 false 时不用再给了 */
export function registerPartOpacities(material: Material, each: (visit: (opacity: number) => boolean) => void): void {
  partOpacities.set(material, each);
}

/** 已经登记过的材质再加上反光（盔甲、金属物品）；要在第一次画之前 */
export function setGloss(material: Material, gloss: number): void {
  const kind = registry.get(material);
  if (kind?.kind === 'surface') registry.set(material, { ...kind, gloss });
}

export function litKindOf(material: Material): LitKind | undefined {
  return registry.get(material);
}

/** x 不透明度，y 自发光（setSurface 设的） */
export function surfaceOf(material: Material): Vector2 {
  let s = surfaces.get(material);
  if (!s) surfaces.set(material, (s = new Vector2(1, 0)));
  return s;
}

function eachMaterial(object: Object3D, visit: (material: Material) => void): void {
  object.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const m = o.material as Material | Material[];
    if (Array.isArray(m)) for (const x of m) visit(x);
    else if (m) visit(m);
  });
}

const finite = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

/** Composition.setSurface：object 里引擎材质的不透明度和自发光 */
export function setSurface(object: Object3D, surface: CompositionSurface): void {
  const opacity = finite(surface.opacity, 1, 0, 1);
  const emission = finite(surface.emission, 0, 0, LIGHT_LIMITS.intensity);
  eachMaterial(object, (m) => {
    if (registry.has(m)) surfaceOf(m).set(opacity, emission);
  });
}

// ---- 半透明 ----
//
// 整体不透明度不混合（角色由相交的部件组成，排不出顺序），而是按阈值取舍：不透明度小于阈值的片元不画。
// 阈值取遍 0–1 再平均，就是准确的半透明，遮挡、雾、景深也都各按自己的深度算。一个子帧里：
// - 场景里半透明的取值只有一两种时，每段画一遍、按段长加权，结果是准确的；
// - 取值多、或者子帧够多时，2 × 2 个超采样像素各占一段（降采样时正好平均掉），几遍、几个子帧再把每段分细。

/** 一遍：weight 是这一遍的权重；阈值 = base + quad × 格号（0–3）+ fine × 点阵（0–1）；turn 是格号转几格 */
export interface FadePass { weight: number; base: number; quad: number; fine: number; turn: number }
/** 只能画一遍、又要各种不透明度都对的时候：2 × 2 套 4 × 4 的点阵，不靠子帧 */
const ONCE: FadePass = Object.freeze({ weight: 1, base: 0, quad: 0.25, fine: 0.25, turn: 0 });
const SOLID: readonly FadePass[] = Object.freeze([Object.freeze({ weight: 1, base: 0.5, quad: 0, fine: 0, turn: 0 })]);

/** 子帧少的时候，同一个子帧最多画几遍 */
export const fadeLimit = (subframes: number): number => (subframes >= 4 ? 1 : subframes === 1 ? 4 : 2);

/** opacities：场景里 0–1 之间的不同取值；null 是太多，不逐个数了 */
export function fadePasses(opacities: readonly number[] | null, subframe: number, subframes: number): readonly FadePass[] {
  if (opacities?.length === 0) return SOLID;
  const limit = fadeLimit(subframes);
  if (opacities && opacities.length + 1 <= limit) {
    const cuts = [0, ...[...opacities].sort((a, b) => a - b), 1];
    return cuts.slice(1).map((to, i) => ({ weight: to - cuts[i]!, base: (to + cuts[i]!) / 2, quad: 0, fine: 0, turn: 0 }));
  }
  // 子帧的先后打散，免得阈值跟着快门里的运动走
  let step = Math.max(1, Math.round(subframes * 0.382));
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  while (gcd(step, subframes) !== 1) step++;
  const order = (subframe * step) % subframes;
  return Array.from({ length: limit }, (_, i) => ({ weight: 1 / limit, base: (i + order / subframes) / (4 * limit), quad: 0.25, fine: 1 / (4 * limit * subframes), turn: subframe % 4 }));
}

/** 场景里看得见的东西有哪些 0–1 之间的不透明度；超过 max 种时返回 null */
export function sceneOpacities(scene: Object3D, max: number): number[] | null {
  const found: number[] = [];
  const add = (o: number): boolean => {
    if (o > 0 && o < 1 && !found.some((x) => Math.abs(x - o) < 1 / 512)) found.push(o);
    return found.length <= max;
  };
  const visit = (o: Object3D): boolean => {
    if (!o.visible) return true;
    if (o instanceof Mesh) {
      const list = (Array.isArray(o.material) ? o.material : [o.material]) as Material[];
      const instances = (o as { isInstancedMesh?: boolean }).isInstancedMesh ? (o.geometry.getAttribute('instanceOpacity') as BufferAttribute | undefined) : undefined;
      for (const m of list) {
        if (!m || !registry.has(m)) continue;
        // 实体的着色器不看 material.opacity
        const whole = surfaceOf(m).x * (m instanceof ShaderMaterial ? 1 : m.opacity);
        const parts = partOpacities.get(m);
        if (parts) {
          parts((k) => add(whole * k));
          if (found.length > max) return false;
        } else if (instances) {
          const count = (o as unknown as { count: number }).count;
          for (let i = 0; i < count; i++) if (!add(whole * instances.getX(i))) return false;
        } else if (!add(whole)) return false;
      }
    }
    return o.children.every(visit);
  };
  return visit(scene) ? found : null;
}

// ---- 着色器 ----

const VARYING = 'varying highp vec3 vLitPos;\n';

/** uLitMode：0 不在带灯光的合成里（和原来一样），1 没有灯（保留烘好的明暗），2 有灯，3 正在画阴影贴图，4 光影接管、只取覆盖率和深度（见 LightRig.depthOnly） */
const FRAGMENT_COMMON = /* glsl */ `
uniform highp int uLitMode;
uniform vec2 uLitSurface;
uniform highp vec4 uLitCut;
const float LIT_BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void litDither(float k) {
  if (k >= 1.0) return;
  ivec2 c = ivec2(gl_FragCoord.xy);
  // 阴影贴图：4 × 4 点阵，取影子时正好平均 4 × 4 格
  ivec2 p = (uLitMode >= 3 ? c : c >> 1) % 4;
  float t = (LIT_BAYER[p.y * 4 + p.x] + 0.5) / 16.0;
  if (uLitMode < 3) {
    int q = ((c.x & 1) * 2) ^ ((c.y & 1) * 3);
    t = uLitCut.x + uLitCut.y * float((q + int(uLitCut.w)) & 3) + uLitCut.z * t;
  }
  if (k < t) discard;
}
`;

const FRAGMENT_LIGHT = /* glsl */ `
varying highp vec3 vLitPos;
uniform vec3 uLitAmbient;
uniform highp int uLitDirCount;
uniform vec3 uLitDir[${LIGHT_LIMITS.directional}];
uniform vec3 uLitDirColor[${LIGHT_LIMITS.directional}];
uniform highp int uLitPointCount;
uniform highp vec4 uLitPoint[${LIGHT_LIMITS.point}];
uniform vec3 uLitPointColor[${LIGHT_LIMITS.point}];
uniform highp int uLitShadowIndex;
uniform highp mat4 uLitShadowMatrix;
uniform highp vec3 uLitShadowInfo; // 贴图上一格的 uv、一格的世界长度、深度偏移
uniform highp sampler2DShadow uLitShadow;
uniform highp int uLitPtShadows; // 前几盏点光源投影子
uniform float uLitPtStrength[${LIGHT_LIMITS.pointShadows}];
uniform highp float uLitPtRows;
uniform highp sampler2DShadow uLitPtShadow;
// 点光源的影子：从灯看过去落在哪个面的小格里（六个面的朝向同 LightRig.pointCamera）
float litPointShadow(int i, vec3 n, highp vec3 to, float slope) {
  float range = uLitPoint[i].w;
  highp vec3 a = abs(to);
  float reach = max(a.x, max(a.y, a.z));
  const float T = ${POINT_SHADOW_TILE}.0;
  highp vec3 v = -to + n * (reach * 2.0 / T) * (1.0 + 2.0 * slope);
  a = abs(v);
  float m = max(a.x, max(a.y, a.z));
  float face;
  highp vec2 uv;
  if (a.x >= a.y && a.x >= a.z) { face = v.x > 0.0 ? 0.0 : 1.0; uv = vec2(v.x > 0.0 ? v.z : -v.z, v.y); }
  else if (a.y >= a.z) { face = v.y > 0.0 ? 2.0 : 3.0; uv = vec2(v.y > 0.0 ? v.x : -v.x, v.z); }
  else { face = v.z > 0.0 ? 4.0 : 5.0; uv = vec2(v.z > 0.0 ? -v.x : v.x, v.y); }
  float near = max(range * 0.002, 0.5);
  m = max(m, near);
  // 视角比 90° 宽一点点，边上留 4 格给柔化用
  uv = uv / m * ((T - 8.0) / T) * 0.5 + 0.5;
  highp float z = (range + near) / (range - near) - 2.0 * range * near / ((range - near) * m * 0.998);
  z = z * 0.5 + 0.5;
  if (z >= 1.0) return 1.0;
  highp vec2 size = vec2(6.0, uLitPtRows);
  highp vec2 at = (vec2(face, float(i)) + uv) / size;
  highp vec2 texel = 1.0 / (T * size);
  float sum = 0.0;
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) sum += texture(uLitPtShadow, vec3(at + (vec2(float(x), float(y)) - 1.5) * texel, z));
  return sum / 16.0;
}
vec3 litN = vec3(0.0, 1.0, 0.0);
float litSun = 1.0; // 投影子的那盏平行光照不照得到
float litShadow(vec3 n, float slope) {
  vec3 p = (uLitShadowMatrix * vec4(vLitPos + n * uLitShadowInfo.y * (0.75 + 1.5 * slope), 1.0)).xyz;
  vec2 edge = min(p.xy, 1.0 - p.xy);
  float inside = min(edge.x, edge.y);
  if (inside <= 0.0 || p.z >= 1.0) return 1.0;
  float z = p.z - uLitShadowInfo.z;
  float sum = 0.0;
  // 4 × 4 格：半透明的东西在阴影贴图里是 4 × 4 的点阵，正好平均成均匀的一片
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) sum += texture(uLitShadow, vec3(p.xy + (vec2(float(x), float(y)) - 1.5) * uLitShadowInfo.x, z));
  // 靠近阴影范围的边上淡出，免得有一条硬边
  return mix(1.0, sum / 16.0, clamp(inside / 0.05, 0.0, 1.0));
}
// 照到这一点的光（线性）。emission 是自发光
vec3 litLight(float emission) {
  if (uLitMode < 2) return vec3(1.0 + emission);
  if (uLitMode == 3) return vec3(0.0);
  highp vec3 c = cross(dFdx(vLitPos), dFdy(vLitPos));
  highp float len = length(c);
  vec3 n = len > 0.0 ? c / len : vec3(0.0, 1.0, 0.0);
  litN = n;
  // 环境光带上游戏的面明暗（顶 1、底 0.5、南北 0.8、东西 0.6，sRGB 系数），只有环境光时方块仍看得出棱角
  vec3 w = n * n;
  float shade = w.x * 0.6 + w.y * (n.y > 0.0 ? 1.0 : 0.5) + w.z * 0.8;
  vec3 sum = uLitAmbient * pow((shade + 0.055) / 1.055, 2.4);
  for (int i = 0; i < ${LIGHT_LIMITS.directional}; i++) {
    if (i >= uLitDirCount) break;
    float d = dot(n, uLitDir[i]);
    if (d <= 0.0) continue;
    if (i == uLitShadowIndex) {
      litSun = litShadow(n, sqrt(1.0 - min(d * d, 1.0)));
      d *= litSun;
    }
    sum += uLitDirColor[i] * d;
  }
  for (int i = 0; i < ${LIGHT_LIMITS.point}; i++) {
    if (i >= uLitPointCount) break;
    highp vec3 to = uLitPoint[i].xyz - vLitPos;
    highp float dist = length(to);
    float x = dist / uLitPoint[i].w;
    if (x >= 1.0) continue;
    float fall = 1.0 - x * x;
    float d = dist > 0.0 ? max(0.0, dot(n, to / dist)) : 1.0;
    if (d <= 0.0) continue;
    if (i < uLitPtShadows) d *= mix(1.0, litPointShadow(i, n, to, sqrt(1.0 - min(d * d, 1.0))), uLitPtStrength[i]);
    sum += uLitPointColor[i] * d * fall * fall;
  }
  return sum + emission;
}
`;

/** 反光：平行光的高光（粗糙的金属）加上倒映的天空（按反射方向在天顶、地平线、地面之间取色）。在 litLight 之后调用 */
const FRAGMENT_GLOSS = /* glsl */ `
uniform highp vec4 uLitEye; // 镜头的位置；w 为 1 时是朝镜头的方向（正交相机）
uniform float uLitShine;
uniform float uLitGloss;
uniform vec3 uLitEnv[3];
vec3 litGloss(vec3 albedo) {
  if (uLitMode != 2 || uLitShine <= 0.0) return vec3(0.0);
  vec3 v = uLitEye.w > 0.5 ? uLitEye.xyz : normalize(uLitEye.xyz - vLitPos);
  float nv = max(dot(litN, v), 0.05);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${LIGHT_LIMITS.directional}; i++) {
    if (i >= uLitDirCount) break;
    float nl = dot(litN, uLitDir[i]);
    if (nl <= 0.0) continue;
    vec3 h = normalize(uLitDir[i] + v);
    float nh = max(dot(litN, h), 0.0);
    float q = nh * nh * (0.035 - 1.0) + 1.0;
    float f = 0.35 + 0.65 * pow(1.0 - max(dot(h, v), 0.0), 5.0);
    sum += uLitDirColor[i] * min(4.0, 0.035 / (3.14159 * q * q) * f * nl / (4.0 * max(nl, nv) + 0.1)) * (i == uLitShadowIndex ? litSun : 1.0);
  }
  vec3 r = reflect(-v, litN);
  vec3 sky = r.y >= 0.0 ? mix(uLitEnv[1], uLitEnv[0], sqrt(r.y)) : mix(uLitEnv[1], uLitEnv[2], min(1.0, sqrt(-r.y) * 1.4));
  sum += sky * (0.03 + 0.7 * pow(1.0 - nv, 3.0));
  // 贴图上亮的像素更反光，暗的（缝隙、皮带）几乎不反
  float peak = max(albedo.r, max(albedo.g, albedo.b));
  return sum * mix(vec3(peak), albedo, 0.55) * (0.35 + 0.65 * smoothstep(0.02, 0.4, peak)) * 1.6 * uLitGloss * uLitShine;
}
`;

/** 实体着色器（player-model.ts）里算明暗的那一句和输出，换不上时报错，免得悄悄不受光 */
function swap(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`lighting: shader anchor not found: ${from.slice(0, 60)}`);
  return source.replace(from, to);
}

/** 附魔光效（glint.ts）里取底色、截断的两句 */
export const GLINT_BASE_LINE = 'vec3 b = hasMask > 0.5 ? toSrgb(base.rgb) : vec3(0.5);';
export const GLINT_ADD_LINE = 'gl_FragColor = vec4(max(toLinear(min(b + s * s, vec3(1.0))) - toLinear(b), vec3(0.0)), 1.0);';

/** 结构逐方块的抖动（structures.ts）那一句 */
export const STRUCTURE_FADE_LINE = 'if (k < 1.0) {';

export const ENTITY_SHADE_LINE = 'float l = min(1.0, (max(0.0, dot(light0, n)) + max(0.0, dot(light1, n))) * 0.6 + 0.4);';

/** 投影子的那盏平行光的阴影贴图：画面处理的边缘亮边用（look.ts） */
export interface SunShadow { map: Texture; matrix: Matrix4; texel: number }

export class LightRig {
  /** 所有改过的材质共用的统一变量；Compositor 画每个合成之前设好，画完放回 0 */
  private readonly uniforms: Record<string, IUniform> = {
    uLitMode: { value: 0 },
    uLitAmbient: { value: new Vector3() },
    uLitDirCount: { value: 0 },
    uLitDir: { value: Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3(0, 1, 0)) },
    uLitDirColor: { value: Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3()) },
    uLitPointCount: { value: 0 },
    uLitPoint: { value: Array.from({ length: LIGHT_LIMITS.point }, () => new Vector4(0, 0, 0, 1)) },
    uLitPointColor: { value: Array.from({ length: LIGHT_LIMITS.point }, () => new Vector3()) },
    uLitShadowIndex: { value: -1 },
    uLitShadowMatrix: { value: new Matrix4() },
    uLitShadowInfo: { value: new Vector3() },
    uLitShadow: { value: null },
    uLitCut: { value: new Vector4(0.5, 0, 0, 0) },
    uLitPtStrength: { value: Array.from({ length: LIGHT_LIMITS.pointShadows }, () => 1) },
    uLitPtShadows: { value: 0 },
    uLitPtRows: { value: 1 },
    uLitPtShadow: { value: null },
    uLitEye: { value: new Vector4() },
    uLitShine: { value: 0 },
    uLitEnv: { value: [new Vector3(), new Vector3(), new Vector3()] },
  };
  /** 正在画的这个合成里太阳的影子；没有投影子的平行光时为 null */
  sun: SunShadow | null = null;
  private readonly patched = new WeakSet<Material>();
  private readonly shadowCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly faceCamera = new PerspectiveCamera((Math.atan(POINT_SHADOW_TILE / (POINT_SHADOW_TILE - 8)) * 360) / Math.PI, 1, 1, 2);

  constructor() {
    // 结构的半透明面排序（structure-mesh.ts）看到它就不为阴影重排
    this.shadowCamera.userData.shadowPass = true;
    this.faceCamera.userData.shadowPass = true;
  }

  /** 改场景里登记过、还没改过的材质；编译之前和每次画之前调用 */
  patchScene(scene: Object3D): void {
    eachMaterial(scene, this.patchOnce);
  }

  private readonly patchOnce = (m: Material): void => {
    if (this.patched.has(m)) return;
    this.patched.add(m);
    const kind = registry.get(m);
    if (kind) this.patch(m, kind);
  };

  private patch(m: Material, kind: LitKind): void {
    const shared = this.uniforms;
    const surface = { value: surfaceOf(m) };
    const glint = kind.kind === 'glint';
    const gloss = kind.kind === 'surface' ? (kind.gloss ?? 0) : 0;
    const lit = kind.kind === 'surface' || glint;
    const { compile: prevCompile, key: prevKey } = originalCompile(m);
    originals.set(m, { compile: prevCompile, key: prevKey });
    const shaderMaterial = m instanceof ShaderMaterial;
    m.onBeforeCompile = (shader, renderer) => {
      prevCompile.call(m, shader, renderer);
      for (const k in shared) shader.uniforms[k] = shared[k]!;
      shader.uniforms.uLitSurface = surface;
      if (gloss > 0) shader.uniforms.uLitGloss = { value: gloss };
      const emission = kind.luminance ? 'uLitSurface.y * vLitLuminance' : 'uLitSurface.y';
      const head = FRAGMENT_COMMON + (lit ? FRAGMENT_LIGHT : '') + (gloss > 0 ? FRAGMENT_GLOSS : '') + (kind.luminance ? 'varying float vLitLuminance;\n' : '');
      let v = shader.vertexShader;
      let f = shader.fragmentShader;
      if (shaderMaterial) {
        f = swap(head + f, 'void main() {', 'void main() {\n  if (uLitMode != 0) litDither(uLitSurface.x);');
        if (glint) {
          // 光效按底下那层受光以后的颜色加：暗处的光效跟着暗，亮处同没有灯时
          v = swap(VARYING + v, 'void main() {', 'void main() {\n  vLitPos = (modelMatrix * vec4(position, 1.0)).xyz;');
          f = swap(f, GLINT_BASE_LINE, `${GLINT_BASE_LINE}\n  if (uLitMode >= 2) b = toSrgb((hasMask > 0.5 ? base.rgb : vec3(0.21404114)) * litLight(uLitSurface.y));`);
          f = swap(f, GLINT_ADD_LINE, `${GLINT_ADD_LINE}\n  if (uLitMode >= 2) gl_FragColor.rgb = max(toLinear(b + s * s) - toLinear(b), vec3(0.0));`);
        } else if (lit) {
          v = swap(VARYING + v, 'void main() {', 'void main() {\n  vLitPos = (modelMatrix * vec4(position, 1.0)).xyz;');
          f = swap(f, ENTITY_SHADE_LINE, `${ENTITY_SHADE_LINE}\n  if (uLitMode >= 2) l = 1.0;`);
          f = swap(f, '#include <colorspace_fragment>', `if (uLitMode != 0) ${gloss > 0 ? `{ vec3 litBase = gl_FragColor.rgb; gl_FragColor.rgb *= litLight(${emission}); gl_FragColor.rgb += litGloss(litBase); }` : `gl_FragColor.rgb *= litLight(${emission});`}\n  #include <colorspace_fragment>`);
        }
      } else {
        const instanced = f.includes('vInstanceOpacity');
        // 结构逐方块的不透明度原来自己抖动，在这里和别的合在一起算
        const blocks = f.includes('vBlockOpacity');
        if (blocks) f = swap(f, STRUCTURE_FADE_LINE, STRUCTURE_FADE_LINE.replace('k < 1.0', 'uLitMode == 0 && k < 1.0'));
        f = swap(f, '#include <common>', `#include <common>\n${head}`);
        // 整体不透明度改由抖动表现：alphaTest 只看贴图自己的 alpha，不混合，前后遮挡与画的顺序无关
        f = swap(f, 'vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, uLitMode == 0 || uLitMode == 4 ? opacity : 1.0 );');
        if (instanced) f = swap(f, 'diffuseColor.a *= vInstanceOpacity;', 'if (uLitMode == 0 || uLitMode == 4) diffuseColor.a *= vInstanceOpacity;');
        f = swap(
          f,
          '#include <alphahash_fragment>',
          `if (uLitMode == 4) litDither(uLitSurface.x${blocks ? ' * vBlockOpacity * uStructOpacity' : ''});
else if (uLitMode != 0) litDither(opacity * uLitSurface.x${instanced ? ' * vInstanceOpacity' : ''}${blocks ? ' * vBlockOpacity * uStructOpacity' : ''} * (uLitMode == 3 ? diffuseColor.a : 1.0));\n#include <alphahash_fragment>`,
        );
        if (lit) {
          v = swap(v, '#include <common>', `#include <common>\n${VARYING}${kind.luminance ? 'attribute float luminance;\nvarying float vLitLuminance;\n' : ''}`);
          v = swap(
            v,
            '#include <project_vertex>',
            `#include <project_vertex>
{
  vec4 litPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  litPos = instanceMatrix * litPos;
#endif
  vLitPos = (modelMatrix * litPos).xyz;
${kind.luminance ? '  vLitLuminance = luminance;\n' : ''}}`,
          );
          f = swap(f, '#include <opaque_fragment>', `if (uLitMode != 0) ${gloss > 0 ? `{ vec3 litBase = outgoingLight; outgoingLight *= litLight(${emission}); outgoingLight += litGloss(litBase); }` : `outgoingLight *= litLight(${emission});`}\n#include <opaque_fragment>`);
        }
      }
      shader.vertexShader = v;
      shader.fragmentShader = f;
    };
    m.customProgramCacheKey = () => `${prevKey}|allay-lit-${kind.kind}${kind.luminance ? '-lum' : ''}${gloss > 0 ? '-gloss' : ''}`;
    m.needsUpdate = true;
  }

  /** 按这个合成的灯设好统一变量；要投影子时返回画阴影用的相机（先调 beginShadow 画完再调 endShadow） */
  apply(state: LightState | null, camera: Camera, look: GlossLook | null = null): OrthographicCamera | null {
    const u = this.uniforms;
    this.sun = null;
    u.uLitShine!.value = look?.on ? look.shine : 0;
    if (look?.on && look.shine > 0) {
      const e = camera.matrixWorld.elements;
      const eye = u.uLitEye!.value as Vector4;
      if (camera.projectionMatrix.elements[15] === 1) eye.set(e[8]!, e[9]!, e[10]!, 1);
      else eye.set(e[12]!, e[13]!, e[14]!, 0);
      const env = u.uLitEnv!.value as Vector3[];
      // 没开天空时倒映环境光
      if (look.sky) [look.top, look.horizon, look.ground].forEach((c, i) => env[i]!.copy(c));
      else if (state) for (const c of env) c.copy(state.ambient);
      else for (const c of env) c.set(0, 0, 0);
    }
    u.uLitShadow!.value = null;
    u.uLitShadowIndex!.value = -1;
    u.uLitPtShadows!.value = 0;
    u.uLitPtShadow!.value = null;
    if (!state || !state.on) {
      u.uLitMode!.value = 1;
      return null;
    }
    u.uLitMode!.value = 2;
    (u.uLitAmbient!.value as Vector3).copy(state.ambient);
    u.uLitDirCount!.value = state.dirCount;
    u.uLitPointCount!.value = state.pointCount;
    for (let i = 0; i < state.dirCount; i++) {
      (u.uLitDir!.value as Vector3[])[i]!.copy(state.dir[i]!);
      (u.uLitDirColor!.value as Vector3[])[i]!.copy(state.dirColor[i]!);
    }
    state.pickShadows(camera);
    for (let i = 0; i < state.pointCount; i++) {
      (u.uLitPoint!.value as Vector4[])[i]!.copy(state.point[state.order[i]!]!);
      (u.uLitPointColor!.value as Vector3[])[i]!.copy(state.pointColor[state.order[i]!]!);
    }
    for (let i = 0; i < state.pointShadows; i++) (u.uLitPtStrength!.value as number[])[i] = state.strength[i]!;
    if (state.shadowIndex < 0) return null;
    const cam = this.shadowCamera;
    const texel = fitShadowCamera(cam, camera, state.dir[state.shadowIndex]!, state.shadowDistance, SHADOW_MAP_SIZE);
    (u.uLitShadowMatrix!.value as Matrix4).makeTranslation(0.5, 0.5, 0.5).multiply(HALF).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    (u.uLitShadowInfo!.value as Vector3).set(1 / SHADOW_MAP_SIZE, texel, (texel * 0.5) / (cam.far - cam.near));
    return cam;
  }

  /** 半透明的东西这一遍按什么阈值取舍 */
  setFade(p: FadePass): void {
    (this.uniforms.uLitCut!.value as Vector4).set(p.base, p.quad, p.fine, p.turn);
  }

  /**
   * 光影接管这个合成：它先用普通材质画一遍世界里的东西，取覆盖率和深度，颜色随后盖掉。两边对不透明度的做法要一样，
   * 覆盖率、深度才和颜色对得上：setSurface 的不透明度按光影程序里的点阵（shaders/programs.ts 的 am_bayer）丢片元，材质和逐实例的照常混合。
   * 画完返回的函数在画光影不管的东西（overlay）之前调用，换回平常的灯
   */
  depthOnly(): () => void {
    const mode = this.uniforms.uLitMode!;
    const before = mode.value as number;
    mode.value = 4;
    return () => {
      mode.value = before;
      this.setFade(ONCE);
    };
  }

  /** 第 i 盏点光源第 face 个面（+X −X +Y −Y +Z −Z）的阴影相机 */
  pointCamera(state: LightState, i: number, face: number): PerspectiveCamera {
    const cam = this.faceCamera;
    const p = state.point[state.order[i]!]!;
    const [fx, fy, fz] = FACES[face]!;
    cam.near = Math.max(p.w * 0.002, 0.5);
    cam.far = p.w;
    cam.up.set(0, fy === 0 ? 1 : 0, fy === 0 ? 0 : 1);
    cam.position.set(p.x, p.y, p.z);
    cam.lookAt(p.x + fx, p.y + fy, p.z + fz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return cam;
  }

  endPointShadow(state: LightState, map: Texture, rows: number): void {
    this.uniforms.uLitMode!.value = 2;
    this.uniforms.uLitPtShadow!.value = map;
    this.uniforms.uLitPtShadows!.value = state.pointShadows;
    this.uniforms.uLitPtRows!.value = rows;
  }

  beginShadow(): void {
    this.uniforms.uLitMode!.value = 3;
  }

  endShadow(state: LightState, map: Texture): void {
    this.uniforms.uLitMode!.value = 2;
    this.uniforms.uLitShadow!.value = map;
    this.uniforms.uLitShadowIndex!.value = state.shadowIndex;
    this.sun = { map, matrix: this.uniforms.uLitShadowMatrix!.value as Matrix4, texel: (this.uniforms.uLitShadowInfo!.value as Vector3).y };
  }

  /** 画完一个合成：别处（主场景、不带灯光的合成）一律按原来的样子画 */
  reset(): void {
    this.uniforms.uLitMode!.value = 0;
    this.sun = null;
    this.uniforms.uLitShadow!.value = null;
    this.uniforms.uLitPtShadow!.value = null;
    this.uniforms.uLitPtShadows!.value = 0;
  }
}

/** 画面设置里跟反光有关的（look.ts 的 LookState） */
export interface GlossLook { on: boolean; shine: number; sky: boolean; top: Vector3; horizon: Vector3; ground: Vector3 }

const HALF = new Matrix4().makeScale(0.5, 0.5, 0.5);
const FACES: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export function createShadowTarget(width = SHADOW_MAP_SIZE, height = SHADOW_MAP_SIZE): WebGLRenderTarget {
  const depth = new DepthTexture(width, height, UnsignedIntType);
  depth.compareFunction = LessEqualCompare;
  depth.magFilter = LinearFilter;
  depth.minFilter = LinearFilter;
  return new WebGLRenderTarget(width, height, { format: RedFormat, type: UnsignedByteType, depthBuffer: true, stencilBuffer: false, generateMipmaps: false, depthTexture: depth });
}

// ---- 阴影范围 ----

const corner = new Vector3();
const centre = new Vector3();
const axisX = new Vector3();
const axisY = new Vector3();
const axisZ = new Vector3();
const basis = new Matrix4();
const corners = Array.from({ length: 8 }, () => new Vector3());

/**
 * 让正交相机正好罩住镜头到 distance 之间看得见的那一段（外接球，镜头转动时大小不变），中心对齐到阴影贴图的格子，
 * 镜头平移时影子的边不会爬。只取决于镜头和光的方向。返回一格的世界长度
 */
export function fitShadowCamera(out: OrthographicCamera, view: Camera, toLight: Vector3, distance: number, size: number): number {
  const inverse = view.projectionMatrixInverse;
  const perspective = view.projectionMatrix.elements[11] === -1;
  centre.set(0, 0, 0);
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, -1).applyMatrix4(inverse);
    const near = Math.max(1e-6, -corner.z);
    if (i & 4) {
      if (perspective) corner.multiplyScalar(Math.max(near, distance) / near);
      else corner.z = -Math.max(near, distance);
    }
    corners[i]!.copy(corner);
    centre.add(corner);
  }
  // 近平面缩成一点的锥体：球心放在轴上、到近处和远处的角一样远；算出来比远平面还远时（镜头很宽）球心就在远平面上
  centre.multiplyScalar(0.125);
  const n = corners[0]!;
  const f = corners[4]!;
  const dz = n.z - f.z;
  const rn = (corners[3]!.x - n.x) ** 2 / 4 + (corners[3]!.y - n.y) ** 2 / 4;
  const rf = (corners[7]!.x - f.x) ** 2 / 4 + (corners[7]!.y - f.y) ** 2 / 4;
  const back = dz > 0 ? Math.min(dz, Math.max(0, (dz * dz + rf - rn) / (2 * dz))) : 0;
  const s = dz > 0 ? back / dz : 0;
  centre.set(((n.x + corners[3]!.x) / 2) * (1 - s) + ((f.x + corners[7]!.x) / 2) * s, ((n.y + corners[3]!.y) / 2) * (1 - s) + ((f.y + corners[7]!.y) / 2) * s, n.z - back);
  let radius = 0;
  for (const c of corners) radius = Math.max(radius, c.distanceTo(centre));
  // 往上取整：浮点误差不会让一格的长度逐帧抖
  radius = Math.max(1, Math.ceil(radius * 16) / 16);
  centre.applyMatrix4(view.matrixWorld);

  axisZ.copy(toLight).normalize();
  axisX.set(0, 1, 0);
  if (Math.abs(axisZ.y) > 0.999) axisX.set(0, 0, 1);
  axisX.cross(axisZ).normalize();
  axisY.crossVectors(axisZ, axisX);
  const texel = (radius * 2) / size;
  const x = Math.round(centre.dot(axisX) / texel) * texel;
  const y = Math.round(centre.dot(axisY) / texel) * texel;
  const z = centre.dot(axisZ);
  // 镜头外、朝光那一侧的东西也要投影子：往光的方向多留 4 个半径
  basis.makeBasis(axisX, axisY, axisZ);
  out.position.set(0, 0, 0).addScaledVector(axisX, x).addScaledVector(axisY, y).addScaledVector(axisZ, z + radius * 5);
  out.quaternion.setFromRotationMatrix(basis);
  out.left = -radius;
  out.right = radius;
  out.top = radius;
  out.bottom = -radius;
  out.near = 0;
  out.far = radius * 6;
  out.updateProjectionMatrix();
  out.updateMatrixWorld(true);
  return texel;
}

// ---- setLighting 的状态 ----

/** 离落选的那盏还差这么多（占距离的比例）时开始淡 */
const SHADOW_FADE = 0.15;

/** 一个合成当前的灯：从模板给的对象里抄出来（模板可以每帧改同一个对象） */
export class LightState {
  on = false;
  readonly ambient = new Vector3();
  dirCount = 0;
  readonly dir = Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3(0, 1, 0));
  readonly dirColor = Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3());
  pointCount = 0;
  readonly point = Array.from({ length: LIGHT_LIMITS.point }, () => new Vector4(0, 0, 0, 1));
  readonly pointColor = Array.from({ length: LIGHT_LIMITS.point }, () => new Vector3());
  private readonly casts = Array.from({ length: LIGHT_LIMITS.point }, () => false);
  /** 画的时候的顺序（下标指向 point）：这一刻投影子的排在前面。pickShadows 填 */
  readonly order: number[] = [];
  /** 前几盏点光源投影子，和各自影子的浓淡 */
  pointShadows = 0;
  readonly strength: number[] = [];
  shadowIndex = -1;
  shadowDistance = DEFAULT_SHADOW_DISTANCE;
  private readonly tmp = new Vector3();

  set(lighting: CompositionLighting | null): void {
    if (lighting === null) {
      this.on = false;
      return;
    }
    if (typeof lighting !== 'object') throw new TypeError('setLighting() expects an object or null');
    const { ambient = [], directional = [], point = [] } = lighting;
    for (const [name, list] of [['ambient', ambient], ['directional', directional], ['point', point]] as const) {
      if (!Array.isArray(list)) throw new TypeError(`setLighting() ${name} must be an array`);
      if (list.length > LIGHT_LIMITS[name]) throw new RangeError(`too many ${name} lights (at most ${LIGHT_LIMITS[name]})`);
    }
    this.on = true;
    this.ambient.set(0, 0, 0);
    for (const l of ambient) this.ambient.add(lightColor(this.tmp, l.color, l.intensity));
    this.dirCount = 0;
    this.shadowIndex = -1;
    for (const l of directional) {
      const i = this.dirCount;
      const d = this.dir[i]!;
      vec(d, l.direction).negate();
      if (d.lengthSq() < 1e-12) continue;
      d.normalize();
      lightColor(this.dirColor[i]!, l.color, l.intensity);
      if (this.dirColor[i]!.lengthSq() === 0) continue;
      if (l.castShadow === true) {
        if (this.shadowIndex >= 0) throw new RangeError('only one directional light may cast shadows in a composition');
        this.shadowIndex = i;
        this.shadowDistance = finite(l.shadowDistance, DEFAULT_SHADOW_DISTANCE, 1, LIGHT_LIMITS.shadowDistance);
      }
      this.dirCount++;
    }
    this.pointCount = 0;
    for (const l of point) {
      const i = this.pointCount;
      const range = finite(l.range, 0, 0, 1e6);
      lightColor(this.pointColor[i]!, l.color, l.intensity);
      if (range <= 0 || this.pointColor[i]!.lengthSq() === 0) continue;
      vec(this.tmp, l.position);
      this.point[i]!.set(this.tmp.x, this.tmp.y, this.tmp.z, range);
      this.casts[i] = l.castShadow === true;
      this.pointCount++;
    }
  }

  /**
   * 投影子的点光源多过上限时，取离镜头最近的几盏。快被换下去的那盏影子先淡掉（和第一盏落选的一样远时正好为 0），
   * 镜头移动时影子不会突然出现或消失。只看这一刻的灯和镜头
   */
  pickShadows(camera: Camera): void {
    const { order, strength, casts, tmp } = this;
    const eye = tmp.setFromMatrixPosition(camera.matrixWorld);
    const far = (i: number) => Math.hypot(this.point[i]!.x - eye.x, this.point[i]!.y - eye.y, this.point[i]!.z - eye.z);
    order.length = 0;
    strength.length = 0;
    for (let i = 0; i < this.pointCount; i++) if (casts[i]) order.push(i);
    const max = LIGHT_LIMITS.pointShadows;
    this.pointShadows = Math.min(max, order.length);
    if (order.length > max) {
      order.sort((a, b) => far(a) - far(b) || a - b);
      const next = far(order[max]!);
      for (let i = 0; i < max; i++) strength.push(next > 0 ? Math.min(1, (next - far(order[i]!)) / (next * SHADOW_FADE)) : 1);
    } else for (let i = 0; i < order.length; i++) strength.push(1);
    for (let i = 0; i < this.pointCount; i++) if (!casts[i]) order.push(i);
  }
}

function vec(out: Vector3, v: unknown): Vector3 {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new TypeError('light direction / position must be three finite numbers');
  return out.set(v[0] as number, v[1] as number, v[2] as number);
}

/** 0xRRGGBB（sRGB）× 强度，线性 */
function lightColor(out: Vector3, color: unknown, intensity: unknown): Vector3 {
  const n = typeof color === 'number' && Number.isInteger(color) && color >= 0 && color <= 0xffffff ? color : 0xffffff;
  const k = finite(intensity, 1, 0, LIGHT_LIMITS.intensity);
  const lin = (b: number) => (b / 255 <= 0.04045 ? b / 255 / 12.92 : ((b / 255 + 0.055) / 1.055) ** 2.4) * k;
  return out.set(lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255));
}
