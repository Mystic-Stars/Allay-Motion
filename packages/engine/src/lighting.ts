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
  NearestFilter,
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
import { drawsLines, lineIdFor, numberLines } from './look-lines';
import type { CompositionLighting, CompositionSurface } from '@allay/template-sdk';

/** 一个合成里同时亮着的灯的上限（固定长度的统一变量数组） */
export const LIGHT_LIMITS = Object.freeze({ ambient: 8, directional: 4, point: 16, area: 4, intensity: 64, shadowDistance: 100_000, pointShadows: 4, areaShadows: 2 });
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
  /** 几何里有逐顶点的材质编号 lineId（图集里一个材质有很多种贴图），描边用；0 是不参与 */
  tiles?: boolean;
  /** 和本体同一个形状、叠在它上面的第几层（从 1 起，几何的单位是模型像素）。实时渲染靠画的先后，路径追踪要按它抬高 */
  over?: number;
}

/** 整个物体画很多份时（object-copies.ts）每一份的不透明度；带灯光的合成里和别的合在一起抖动 */
export const COPY_FADE_LINE = 'copyFade(vCopyOpacity);';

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

/** uLitMode：0 不在带灯光的合成里（和原来一样），1 没有灯（保留烘好的明暗），2 有灯，3 正在画阴影贴图，4 光影接管、只取覆盖率和深度（见 LightRig.depthOnly），5 描边用的面法线和材质编号（look-lines.ts） */
const FRAGMENT_COMMON = /* glsl */ `
uniform highp int uLitMode;
uniform vec2 uLitSurface;
uniform highp vec4 uLitCut;
const float LIT_BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void litDither(float k) {
  if (k >= 1.0) return;
  ivec2 c = ivec2(gl_FragCoord.xy);
  // 阴影贴图：4 × 4 点阵，取影子时正好平均 4 × 4 格
  bool grid = uLitMode == 3 || uLitMode == 4;
  ivec2 p = (grid ? c : c >> 1) % 4;
  float t = (LIT_BAYER[p.y * 4 + p.x] + 0.5) / 16.0;
  if (!grid) {
    int q = ((c.x & 1) * 2) ^ ((c.y & 1) * 3);
    t = uLitCut.x + uLitCut.y * float((q + int(uLitCut.w)) & 3) + uLitCut.z * t;
  }
  if (k < t) discard;
}
`;

const LIGHT_DECLARED = /* glsl */ `
uniform vec3 uLitAmbient;
uniform highp int uLitDirCount;
uniform vec3 uLitDir[${LIGHT_LIMITS.directional}];
uniform vec3 uLitDirColor[${LIGHT_LIMITS.directional}];
uniform highp int uLitPointCount;
uniform highp vec4 uLitPoint[${LIGHT_LIMITS.point}];
uniform vec3 uLitPointColor[${LIGHT_LIMITS.point}];
uniform highp vec4 uLitPointCone[${LIGHT_LIMITS.point}]; // 聚光灯：xyz 朝向，w 外缘夹角的余弦；点光源的 w 是 -2
uniform float uLitPointInner[${LIGHT_LIMITS.point}]; // 从这个余弦往里全亮
uniform highp int uLitAreaCount;
uniform highp vec4 uLitArea[${LIGHT_LIMITS.area}]; // 中心；w 影子最远画到哪
uniform highp vec3 uLitAreaDir[${LIGHT_LIMITS.area}];
uniform highp vec3 uLitAreaU[${LIGHT_LIMITS.area}]; // 半宽、半高两个方向
uniform highp vec3 uLitAreaV[${LIGHT_LIMITS.area}];
uniform vec3 uLitAreaColor[${LIGHT_LIMITS.area}];
uniform highp int uLitArShadows; // 前几盏面光投影子
uniform float uLitArStrength[${LIGHT_LIMITS.areaShadows}];
uniform highp float uLitArRows;
uniform highp sampler2D uLitArShadow;
uniform highp int uLitShadowIndex;
uniform highp mat4 uLitShadowMatrix;
uniform highp vec3 uLitShadowInfo; // 贴图上一格的 uv、一格的世界长度、深度偏移
uniform highp sampler2DShadow uLitShadow;
uniform highp int uLitPtShadows; // 前几盏点光源投影子
uniform float uLitPtStrength[${LIGHT_LIMITS.pointShadows}];
uniform highp float uLitPtRows;
uniform highp sampler2DShadow uLitPtShadow;
`;
const LIGHT_SOURCES = /* glsl */ `${LIGHT_DECLARED}// 点光源的影子：从灯看过去落在哪个面的小格里（六个面的朝向同 LightRig.pointCamera）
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
// 面光的一条边对这一点的贡献（多边形照度的解析解，已除以 2π）
vec3 litEdge(vec3 a, vec3 b) {
  float x = dot(a, b);
  float y = abs(x);
  float v = (0.8543985 + (0.4965155 + 0.0145206 * y) * y) / (3.4175940 + (4.1616724 + y) * y);
  return cross(a, b) * (x > 0.0 ? v : 0.5 * inversesqrt(max(1.0 - x * x, 1e-7)) - v);
}
// 面光从这一点看过去占多大（0–1，朝着它时）：发光面贴着时是 1，远了按距离平方减弱
float litAreaForm(int i, vec3 n) {
  highp vec3 c = uLitArea[i].xyz - vLitPos;
  if (dot(uLitAreaDir[i], c) >= 0.0) return 0.0; // 只照正面
  vec3 p0 = normalize(c - uLitAreaU[i] - uLitAreaV[i]);
  vec3 p1 = normalize(c + uLitAreaU[i] - uLitAreaV[i]);
  vec3 p2 = normalize(c + uLitAreaU[i] + uLitAreaV[i]);
  vec3 p3 = normalize(c - uLitAreaU[i] + uLitAreaV[i]);
  vec3 f = litEdge(p0, p1) + litEdge(p1, p2) + litEdge(p2, p3) + litEdge(p3, p0);
  if (dot(f, c) < 0.0) f = -f;
  // 一部分落到面的背后时：按同样大小的球近似
  float l = length(f);
  return max((l * l + dot(n, f)) / (l + 1.0), 0.0);
}
// 从灯看过去 v 方向上最近的东西有多远（沿最长的那个轴量）
highp float litAreaDepth(int i, highp vec3 v) {
  highp vec3 a = abs(v);
  highp float m = max(a.x, max(a.y, a.z));
  float face;
  highp vec2 uv;
  if (a.x >= a.y && a.x >= a.z) { face = v.x > 0.0 ? 0.0 : 1.0; uv = vec2(v.x > 0.0 ? v.z : -v.z, v.y); }
  else if (a.y >= a.z) { face = v.y > 0.0 ? 2.0 : 3.0; uv = vec2(v.y > 0.0 ? v.x : -v.x, v.z); }
  else { face = v.z > 0.0 ? 4.0 : 5.0; uv = vec2(v.z > 0.0 ? -v.x : v.x, v.y); }
  const float T = ${POINT_SHADOW_TILE}.0;
  uv = uv / m * ((T - 8.0) / T) * 0.5 + 0.5;
  highp float z = texture(uLitArShadow, (vec2(face, float(i)) + uv) / vec2(6.0, uLitArRows)).r;
  float far = uLitArea[i].w;
  float near = max(far * 0.002, 0.5);
  return z >= 1.0 ? 1e9 : 2.0 * far * near / (far + near - (z * 2.0 - 1.0) * (far - near));
}
// 面光的软影：在发光面上取点，看各点到这里的连线被挡住多少。只有从中心画的一张深度图，
// 所以先找挡光的东西大概在多远，再按那个远近看各条连线从哪个方向经过
float litAreaShadow(int i, vec3 n) {
  highp vec3 rel = vLitPos - uLitArea[i].xyz;
  highp vec3 a = abs(rel);
  float reach = max(a.x, max(a.y, a.z));
  if (reach >= uLitArea[i].w) return 1.0;
  float slope = sqrt(max(0.0, 1.0 - pow(dot(n, normalize(rel)), 2.0)));
  rel += n * (reach * 2.0 / ${POINT_SHADOW_TILE}.0) * (1.0 + 2.0 * slope);
  highp float h = dot(rel, n);
  // 每个像素取的点错开，格子由画面位置定
  vec2 shift = fract(52.9829189 * fract(vec2(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)), dot(gl_FragCoord.yx + 47.0, vec2(0.06711056, 0.00583715)))));
  float found = 0.0;
  float at = 0.0;
  for (int j = 0; j < 14; j++) {
    vec2 r = fract(shift + float(j) * vec2(0.7548777, 0.5698403)) * 2.0 - 1.0;
    float s = (float(j) + 0.5) / 14.0 * 0.95;
    highp vec3 d = rel * (1.0 - s) + (uLitAreaU[i] * r.x + uLitAreaV[i] * r.y) * s;
    highp float dn = dot(d, n);
    highp float t = h < 0.0 && dn < 0.0 ? min(h / dn, 1e4) : 1.0 / (1.0 - s);
    a = abs(d);
    highp float mine = max(a.x, max(a.y, a.z)) * t;
    highp float hit = litAreaDepth(i, d);
    if (hit < mine * 0.997) { found += 1.0; at += 1.0 - hit / mine; }
  }
  if (found == 0.0) return 1.0;
  float s = clamp(at / found, 0.0, 0.97);
  float sum = 0.0;
  for (int j = 0; j < 24; j++) {
    vec2 r = fract(shift + float(j) * vec2(0.7548777, 0.5698403)) * 2.0 - 1.0;
    highp vec3 d = rel * (1.0 - s) + (uLitAreaU[i] * r.x + uLitAreaV[i] * r.y) * s;
    highp float dn = dot(d, n);
    highp float t = h < 0.0 && dn < 0.0 ? min(h / dn, 1e4) : 1.0 / (1.0 - s);
    a = abs(d);
    sum += litAreaDepth(i, d) < max(a.x, max(a.y, a.z)) * t * 0.997 ? 0.0 : 1.0;
  }
  return sum / 24.0;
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
`;
const LIGHT_SUM = /* glsl */ `  // 环境光带上游戏的面明暗（顶 1、底 0.5、南北 0.8、东西 0.6，sRGB 系数），只有环境光时方块仍看得出棱角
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
    if (uLitPointCone[i].w > -1.5) d *= smoothstep(uLitPointCone[i].w, uLitPointInner[i], dist > 0.0 ? dot(uLitPointCone[i].xyz, -to / dist) : 1.0);
    if (d <= 0.0) continue;
    if (i < uLitPtShadows) d *= mix(1.0, litPointShadow(i, n, to, sqrt(1.0 - min(d * d, 1.0))), uLitPtStrength[i]);
    sum += uLitPointColor[i] * d * fall * fall;
  }
  for (int i = 0; i < ${LIGHT_LIMITS.area}; i++) {
    if (i >= uLitAreaCount) break;
    float d = litAreaForm(i, n);
    if (d <= 0.0) continue;
    if (i < uLitArShadows) d *= mix(1.0, litAreaShadow(i, n), uLitArStrength[i]);
    sum += uLitAreaColor[i] * d;
  }
`;
const FRAGMENT_LIGHT = /* glsl */ `
varying highp vec3 vLitPos;${LIGHT_SOURCES}// 照到这一点的光（线性）。emission 是自发光
vec3 litLight(float emission) {
  if (uLitMode < 2) return vec3(1.0 + emission);
  if (uLitMode == 3 || uLitMode >= 5) return vec3(0.0);
  highp vec3 c = cross(dFdx(vLitPos), dFdy(vLitPos));
  highp float len = length(c);
  vec3 n = len > 0.0 ? c / len : vec3(0.0, 1.0, 0.0);
  litN = n;
${LIGHT_SUM}  return sum + emission;
}
`;
/** 只有灯光的统一变量 */
export const LIGHT_UNIFORMS = `\nuniform highp int uLitMode;${LIGHT_DECLARED}`;
/** 画面处理里算光：先把 vLitPos 设成世界里的一点，litAt 是朝 n 的面在那里接到的光。统一变量由 LightRig.values() 给 */
export const LIGHT_AT = /* glsl */ `
uniform highp int uLitMode;
highp vec3 vLitPos;${LIGHT_SOURCES}vec3 litAt(vec3 n) {
  if (uLitMode < 2) return vec3(1.0);
${LIGHT_SUM}  return sum;
}
`;

/** 描边：面法线（八面体编码）和材质编号。alpha 总是 1，混合着画的材质写进去也是原样 */
const FRAGMENT_LINE = (tiles: boolean) => /* glsl */ `
uniform float uLitLine;
uniform highp vec2 uLitPassRange;
${tiles ? 'flat varying float vLitLineId;\n' : ''}void litLine() {
  // 合成通道和描边共用实际几何、贴图裁剪和逐实例可见性。6 深度，7 相机空间面法线，8 白色遮罩。
  if (uLitMode >= 6) {
    if (gl_FragColor.a < 0.25) discard;
    highp vec3 data = vec3(1.0);
    if (uLitMode == 6) {
      highp float d = -(viewMatrix * vec4(vLitPos, 1.0)).z;
      data = vec3(clamp((uLitPassRange.y - d) / (uLitPassRange.y - uLitPassRange.x), 0.0, 1.0));
    } else if (uLitMode == 7) {
      highp vec3 face = mat3(viewMatrix) * cross(dFdx(vLitPos), dFdy(vLitPos));
      highp float magnitude = length(face);
      data = 0.5 + 0.5 * (magnitude > 0.0 ? face / magnitude : vec3(0.0, 0.0, 1.0));
    }
    // 数值是 PNG 中期望读到的分量，先还原到线性缓冲，仍由主管线做超采样和 sRGB 直通输出。
    gl_FragColor = vec4(mix(data / 12.92, pow((data + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), data)), 1.0);
    return;
  }
  float id = ${tiles ? 'sign(uLitLine) * vLitLineId' : 'uLitLine'};
  if (id == 0.0 || gl_FragColor.a < 0.25) discard;
  highp vec3 c = cross(dFdx(vLitPos), dFdy(vLitPos));
  highp float len = abs(c.x) + abs(c.y) + abs(c.z);
  c = len > 0.0 ? c / len : vec3(0.0, 0.0, 1.0);
  vec2 e = c.z >= 0.0 ? c.xy : (1.0 - abs(c.yx)) * vec2(c.x >= 0.0 ? 1.0 : -1.0, c.y >= 0.0 ? 1.0 : -1.0);
  gl_FragColor = vec4(e, id, 1.0);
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
    uLitPassRange: { value: new Vector2(0, 1) },
    uLitAmbient: { value: new Vector3() },
    uLitDirCount: { value: 0 },
    uLitDir: { value: Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3(0, 1, 0)) },
    uLitDirColor: { value: Array.from({ length: LIGHT_LIMITS.directional }, () => new Vector3()) },
    uLitPointCount: { value: 0 },
    uLitPoint: { value: Array.from({ length: LIGHT_LIMITS.point }, () => new Vector4(0, 0, 0, 1)) },
    uLitPointColor: { value: Array.from({ length: LIGHT_LIMITS.point }, () => new Vector3()) },
    uLitPointCone: { value: Array.from({ length: LIGHT_LIMITS.point }, () => new Vector4(0, -1, 0, -2)) },
    uLitPointInner: { value: Array.from({ length: LIGHT_LIMITS.point }, () => 1) },
    uLitAreaCount: { value: 0 },
    uLitArea: { value: Array.from({ length: LIGHT_LIMITS.area }, () => new Vector4(0, 0, 0, 1)) },
    uLitAreaDir: { value: Array.from({ length: LIGHT_LIMITS.area }, () => new Vector3(0, -1, 0)) },
    uLitAreaU: { value: Array.from({ length: LIGHT_LIMITS.area }, () => new Vector3()) },
    uLitAreaV: { value: Array.from({ length: LIGHT_LIMITS.area }, () => new Vector3()) },
    uLitAreaColor: { value: Array.from({ length: LIGHT_LIMITS.area }, () => new Vector3()) },
    uLitArStrength: { value: Array.from({ length: LIGHT_LIMITS.areaShadows }, () => 1) },
    uLitArShadows: { value: 0 },
    uLitArRows: { value: 1 },
    uLitArShadow: { value: null },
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
  private readonly tmp = new Vector4();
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
    const line = kind.kind === 'surface';
    const tiles = line && kind.tiles === true;
    // 每次上传时现取：编号在画之前才定（drawLineIds）
    const lineId = { get value() { return lineIdFor(m); } };
    const { compile: prevCompile, key: prevKey } = originalCompile(m);
    originals.set(m, { compile: prevCompile, key: prevKey });
    const shaderMaterial = m instanceof ShaderMaterial;
    m.onBeforeCompile = (shader, renderer) => {
      prevCompile.call(m, shader, renderer);
      for (const k in shared) shader.uniforms[k] = shared[k]!;
      shader.uniforms.uLitSurface = surface;
      if (gloss > 0) shader.uniforms.uLitGloss = { value: gloss };
      if (line) shader.uniforms.uLitLine = lineId;
      const emission = kind.luminance ? 'uLitSurface.y * vLitLuminance' : 'uLitSurface.y';
      const head = FRAGMENT_COMMON + (lit ? FRAGMENT_LIGHT : '') + (gloss > 0 ? FRAGMENT_GLOSS : '') + (line ? FRAGMENT_LINE(tiles) : '') + (kind.luminance ? 'varying float vLitLuminance;\n' : '');
      let v = shader.vertexShader;
      let f = shader.fragmentShader;
      const copies = f.includes(COPY_FADE_LINE);
      if (copies) f = swap(f, COPY_FADE_LINE, `if (uLitMode == 0) ${COPY_FADE_LINE}`);
      const each = copies ? ' * vCopyOpacity' : '';
      const skip = line ? '' : '\n  if (uLitMode >= 5) discard;';
      if (shaderMaterial) {
        f = swap(head + f, 'void main() {', `void main() {${skip}\n  if (uLitMode != 0) litDither(uLitSurface.x${each});`);
        if (glint) {
          // 光效按底下那层受光以后的颜色加：暗处的光效跟着暗，亮处同没有灯时
          v = swap(VARYING + v, 'void main() {', 'void main() {\n  vLitPos = (modelMatrix * vec4(position, 1.0)).xyz;');
          f = swap(f, GLINT_BASE_LINE, `${GLINT_BASE_LINE}\n  if (uLitMode >= 2) b = toSrgb((hasMask > 0.5 ? base.rgb : vec3(0.21404114)) * litLight(uLitSurface.y));`);
          f = swap(f, GLINT_ADD_LINE, `${GLINT_ADD_LINE}\n  if (uLitMode >= 2) gl_FragColor.rgb = max(toLinear(b + s * s) - toLinear(b), vec3(0.0));`);
        } else if (lit) {
          v = swap(VARYING + v, 'void main() {', 'void main() {\n  vec4 litAt = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n  litAt = instanceMatrix * litAt;\n#endif\n  vLitPos = (modelMatrix * litAt).xyz;');
          f = swap(f, ENTITY_SHADE_LINE, `${ENTITY_SHADE_LINE}\n  if (uLitMode >= 2) l = 1.0;`);
          f = swap(f, '#include <colorspace_fragment>', `if (uLitMode != 0) ${gloss > 0 ? `{ vec3 litBase = gl_FragColor.rgb; gl_FragColor.rgb *= litLight(${emission}); gl_FragColor.rgb += litGloss(litBase); }` : `gl_FragColor.rgb *= litLight(${emission});`}\n  #include <colorspace_fragment>\n  if (uLitMode >= 5) litLine();`);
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
          `${skip}if (uLitMode == 4) litDither(uLitSurface.x${each}${blocks ? ' * vBlockOpacity * uStructOpacity' : ''});
else if (uLitMode != 0) litDither(opacity * uLitSurface.x${each}${instanced ? ' * vInstanceOpacity' : ''}${blocks ? ' * vBlockOpacity * uStructOpacity' : ''} * (uLitMode == 3 ? diffuseColor.a : 1.0));\n#include <alphahash_fragment>`,
        );
        if (lit) {
          v = swap(v, '#include <common>', `#include <common>\n${VARYING}${kind.luminance ? 'attribute float luminance;\nvarying float vLitLuminance;\n' : ''}${tiles ? 'attribute float lineId;\nflat varying float vLitLineId;\n' : ''}`);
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
${kind.luminance ? '  vLitLuminance = luminance;\n' : ''}${tiles ? '  vLitLineId = lineId;\n' : ''}}`,
          );
          f = swap(f, '#include <opaque_fragment>', `if (uLitMode != 0) ${gloss > 0 ? `{ vec3 litBase = outgoingLight; outgoingLight *= litLight(${emission}); outgoingLight += litGloss(litBase); }` : `outgoingLight *= litLight(${emission});`}\n#include <opaque_fragment>`);
          if (line) f = swap(f, '#include <dithering_fragment>', '#include <dithering_fragment>\nif (uLitMode >= 5) litLine();');
        }
      }
      shader.vertexShader = v;
      shader.fragmentShader = f;
    };
    m.customProgramCacheKey = () => `${prevKey}|allay-lit-${kind.kind}${kind.luminance ? '-lum' : ''}${gloss > 0 ? '-gloss' : ''}${tiles ? '-tiles' : ''}`;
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
    u.uLitArShadows!.value = 0;
    u.uLitArShadow!.value = null;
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
      (u.uLitPointCone!.value as Vector4[])[i]!.copy(state.cone[state.order[i]!]!);
      (u.uLitPointInner!.value as number[])[i] = state.inner[state.order[i]!]!;
    }
    u.uLitAreaCount!.value = state.areaCount;
    for (let i = 0; i < state.areaCount; i++) {
      const a = state.area[state.areaOrder[i]!]!;
      (u.uLitArea!.value as Vector4[])[i]!.set(a.position.x, a.position.y, a.position.z, a.reach);
      (u.uLitAreaDir!.value as Vector3[])[i]!.copy(a.direction);
      (u.uLitAreaU!.value as Vector3[])[i]!.copy(a.u);
      (u.uLitAreaV!.value as Vector3[])[i]!.copy(a.v);
      (u.uLitAreaColor!.value as Vector3[])[i]!.copy(a.color);
    }
    for (let i = 0; i < state.areaShadows; i++) (u.uLitArStrength!.value as number[])[i] = state.areaStrength[i]!;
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

  /** 合成通道不用光照结果，仍保留原材质里的镂空和透明度取舍。画完由调用者 reset。 */
  setRenderPass(kind: 'depth' | 'normal' | 'mask', near = 0, far = 1): void {
    this.uniforms.uLitMode!.value = kind === 'depth' ? 6 : kind === 'normal' ? 7 : 8;
    (this.uniforms.uLitPassRange!.value as Vector2).set(near, far);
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

  /** 第 i 盏点光源（聚光灯）第 face 个面（+X −X +Y −Y +Z −Z）的阴影相机；聚光灯照不到这个面时为 null */
  pointCamera(state: LightState, i: number, face: number): PerspectiveCamera | null {
    const cone = state.cone[state.order[i]!]!;
    return cone.w > -1.5 && !faceSees(face, cone, Math.acos(cone.w)) ? null : this.lampCamera(state.point[state.order[i]!]!, face);
  }

  /** 第 i 盏面光第 face 个面的阴影相机；整个面都在灯背后时为 null */
  areaCamera(state: LightState, i: number, face: number): PerspectiveCamera | null {
    const a = state.area[state.areaOrder[i]!]!;
    return faceSees(face, a.direction, Math.PI / 2) ? this.lampCamera(this.tmp.set(a.position.x, a.position.y, a.position.z, a.reach), face) : null;
  }

  private lampCamera(p: Vector4, face: number): PerspectiveCamera {
    const cam = this.faceCamera;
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

  endAreaShadow(state: LightState, map: Texture, rows: number): void {
    this.uniforms.uLitMode!.value = 2;
    this.uniforms.uLitArShadow!.value = map;
    this.uniforms.uLitArShadows!.value = state.areaShadows;
    this.uniforms.uLitArRows!.value = rows;
  }

  /** draw 里画的东西只写面法线和材质编号（描边）。悦灵、史莱姆外壳这种平时不写深度的半透明层，这一遍也写，不然身后的线会透过来 */
  drawLineIds(scene: Object3D, draw: () => void): void {
    const mode = this.uniforms.uLitMode!;
    const before = mode.value as number;
    const materials = new Set<Material>();
    eachMaterial(scene, (m) => {
      if (registry.get(m)?.kind === 'surface') materials.add(m);
    });
    numberLines(materials);
    const flat = [...materials].filter((m) => !m.depthWrite && drawsLines(m));
    for (const m of flat) m.depthWrite = true;
    mode.value = 5;
    try {
      draw();
    } finally {
      for (const m of flat) m.depthWrite = false;
      mode.value = before;
    }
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

  /** 现在的灯和阴影贴图，给画面处理里用 LIGHT_AT 的一步；用完要把贴图放掉 */
  values(): Record<string, unknown> {
    return Object.fromEntries(Object.entries(this.uniforms).map(([k, u]) => [k, u.value as unknown]));
  }

  /** 画完一个合成：别处（主场景、不带灯光的合成）一律按原来的样子画 */
  reset(): void {
    this.uniforms.uLitMode!.value = 0;
    this.sun = null;
    this.uniforms.uLitShadow!.value = null;
    this.uniforms.uLitPtShadow!.value = null;
    this.uniforms.uLitPtShadows!.value = 0;
    this.uniforms.uLitArShadow!.value = null;
    this.uniforms.uLitArShadows!.value = 0;
  }
}

/** 画面设置里跟反光有关的（look.ts 的 LookState） */
export interface GlossLook { on: boolean; shine: number; sky: boolean; top: Vector3; horizon: Vector3; ground: Vector3 }

const HALF = new Matrix4().makeScale(0.5, 0.5, 0.5);
const FACES: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** 从灯看过去，方向 axis、张开 angle（弧度）的锥有没有碰到立方体的这个面（面的角离面中心 54.7°，再多留一点） */
function faceSees(face: number, axis: { x: number; y: number; z: number }, angle: number): boolean {
  const [x, y, z] = FACES[face]!;
  return Math.acos(Math.min(1, Math.max(-1, x * axis.x + y * axis.y + z * axis.z))) < angle + 0.97;
}

/** compare 为 false 时着色器读到的是深度本身（面光的影子要知道挡光的东西多远） */
export function createShadowTarget(width = SHADOW_MAP_SIZE, height = SHADOW_MAP_SIZE, compare = true): WebGLRenderTarget {
  const depth = new DepthTexture(width, height, UnsignedIntType);
  if (compare) depth.compareFunction = LessEqualCompare;
  depth.magFilter = depth.minFilter = compare ? LinearFilter : NearestFilter;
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

/** 面光：朝 direction 一面发光的矩形，u、v 是半宽、半高 */
export interface AreaState { position: Vector3; direction: Vector3; u: Vector3; v: Vector3; color: Vector3; castShadow: boolean; reach: number }
/** 面光的影子画到长边的多少倍远：那里的光不到最亮处的千分之一 */
const AREA_REACH = 32;
/** 聚光灯的锥角（整个张角，度） */
export const SPOT_ANGLE = Object.freeze({ min: 1, max: 170, default: 45, softness: 0.3 });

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
  /** 聚光灯的朝向和外缘夹角的余弦（点光源的 w 是 −2），和从哪个余弦往里全亮 */
  readonly cone = Array.from({ length: LIGHT_LIMITS.point }, () => new Vector4(0, -1, 0, -2));
  readonly inner = Array.from({ length: LIGHT_LIMITS.point }, () => 1);
  areaCount = 0;
  readonly area: AreaState[] = Array.from({ length: LIGHT_LIMITS.area }, () => ({ position: new Vector3(), direction: new Vector3(0, -1, 0), u: new Vector3(), v: new Vector3(), color: new Vector3(), castShadow: false, reach: 1 }));
  /** 面光画的顺序、前几盏投影子、影子的浓淡，同点光源 */
  readonly areaOrder: number[] = [];
  areaShadows = 0;
  readonly areaStrength: number[] = [];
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
    const { ambient = [], directional = [], point = [], spot = [], area = [] } = lighting;
    for (const [name, list] of [['ambient', ambient], ['directional', directional], ['point', point], ['spot', spot], ['area', area]] as const) {
      if (!Array.isArray(list)) throw new TypeError(`setLighting() ${name} must be an array`);
      const max = name === 'spot' ? LIGHT_LIMITS.point : LIGHT_LIMITS[name];
      if (list.length > max) throw new RangeError(`too many ${name} lights (at most ${max})`);
    }
    if (point.length + spot.length > LIGHT_LIMITS.point) throw new RangeError(`too many point and spot lights (at most ${LIGHT_LIMITS.point} together)`);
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
    for (const [k, l] of [...point, ...spot].entries()) {
      const beam = k < point.length ? undefined : spot[k - point.length];
      const i = this.pointCount;
      const range = finite(l.range, 0, 0, 1e6);
      lightColor(this.pointColor[i]!, l.color, l.intensity);
      if (range <= 0 || this.pointColor[i]!.lengthSq() === 0) continue;
      vec(this.tmp, l.position);
      this.point[i]!.set(this.tmp.x, this.tmp.y, this.tmp.z, range);
      this.casts[i] = l.castShadow === true;
      if (beam) {
        const half = (finite(beam.angle, SPOT_ANGLE.default, SPOT_ANGLE.min, SPOT_ANGLE.max) * Math.PI) / 360;
        const d = vec(this.tmp, beam.direction);
        if (d.lengthSq() < 1e-12) continue;
        d.normalize();
        this.cone[i]!.set(d.x, d.y, d.z, Math.cos(half));
        // 最硬也留一点过渡，边不会有锯齿
        this.inner[i] = Math.cos(half * (1 - finite(beam.softness, SPOT_ANGLE.softness, 0.01, 1)));
      } else this.cone[i]!.set(0, -1, 0, -2);
      this.pointCount++;
    }
    this.areaCount = 0;
    for (const l of area) {
      const a = this.area[this.areaCount]!;
      const width = finite(l.width, 0, 0, 1e5);
      const height = finite(l.height, 0, 0, 1e5);
      lightColor(a.color, l.color, l.intensity);
      vec(a.position, l.position);
      vec(a.direction, l.direction);
      vec(a.u, l.right);
      if (width <= 0 || height <= 0 || a.color.lengthSq() === 0 || a.direction.lengthSq() < 1e-12) continue;
      a.direction.normalize();
      a.u.addScaledVector(a.direction, -a.u.dot(a.direction));
      if (a.u.lengthSq() < 1e-12) continue;
      a.u.normalize();
      a.v.crossVectors(a.direction, a.u).multiplyScalar(height / 2);
      a.u.multiplyScalar(width / 2);
      a.castShadow = l.castShadow === true;
      a.reach = Math.max(width, height) * AREA_REACH;
      this.areaCount++;
    }
  }

  /**
   * 投影子的点光源多过上限时，取离镜头最近的几盏。快被换下去的那盏影子先淡掉（和第一盏落选的一样远时正好为 0），
   * 镜头移动时影子不会突然出现或消失。只看这一刻的灯和镜头
   */
  pickShadows(camera: Camera): void {
    const eye = this.tmp.setFromMatrixPosition(camera.matrixWorld);
    const far = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
    this.pointShadows = pick(this.order, this.strength, this.pointCount, LIGHT_LIMITS.pointShadows, (i) => this.casts[i]!, (i) => far(this.point[i]!));
    this.areaShadows = pick(this.areaOrder, this.areaStrength, this.areaCount, LIGHT_LIMITS.areaShadows, (i) => this.area[i]!.castShadow, (i) => far(this.area[i]!.position));
  }
}

/** 投影子的排在前面，多过 max 时按远近取；填 order、strength，返回几盏投影子 */
function pick(order: number[], strength: number[], count: number, max: number, casts: (i: number) => boolean, far: (i: number) => number): number {
  order.length = 0;
  strength.length = 0;
  for (let i = 0; i < count; i++) if (casts(i)) order.push(i);
  const used = Math.min(max, order.length);
  if (order.length > max) {
    order.sort((a, b) => far(a) - far(b) || a - b);
    const next = far(order[max]!);
    for (let i = 0; i < max; i++) strength.push(next > 0 ? Math.min(1, (next - far(order[i]!)) / (next * SHADOW_FADE)) : 1);
  } else for (let i = 0; i < order.length; i++) strength.push(1);
  for (let i = 0; i < count; i++) if (!casts(i)) order.push(i);
  return used;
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
