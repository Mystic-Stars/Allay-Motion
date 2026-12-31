// 三维场景的画面处理（docs/02-engine.md 2.12.2）：Composition.setLook 背后的实现。场景画完以后，按它的深度依次做
// 环境光遮蔽、边缘亮边、天空与雾 → 景深 → 微粒 → 泛光 → 曝光、色温、暗角、高光压缩，结果写回合成自己的缓冲。
//
// 只有调过 setLook 的合成才会走到这里，别的合成一条通道都不多。缓冲在画每个合成时当场用完，尺寸相同的合成共用一套。
// 随机的东西（云、微粒）全由整数哈希、模板给的 time 和镜头算出来，不读真实时间（硬性规则 2）。
import {
  AdditiveBlending,
  AddEquation,
  AlwaysDepth,
  BufferGeometry,
  CustomBlending,
  DataUtils,
  DepthTexture,
  Float32BufferAttribute,
  FloatType,
  GLSL3,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RawShaderMaterial,
  RedFormat,
  RGBAFormat,
  Scene,
  SrcAlphaFactor,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  ZeroFactor,
  type Camera,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { CompositionLook } from '@allay/template-sdk';
import { createShadowTarget, type LightState, type SunShadow } from './lighting';
import { MirrorView, REFLECT_DEFAULTS, REFLECT_MAIN, ripplePhases, rippleTile, waterLight } from './reflect';
import { BEVEL_FRAGMENT } from './look-bevel';
import { LINES_FRAGMENT } from './look-lines';
import { SHAFTS_AT, SHAFTS_BLUR_FRAGMENT, SHAFTS_FRAGMENT } from './look-shafts';
import { AO_BLUR_FRAGMENT, AO_FRAGMENT, SURFACE } from './look-surface';

export const LOOK_LIMITS = Object.freeze({ aperture: 96, bloom: 8, exposure: 8, motes: 20_000, distance: 1_000_000, occlusion: 4, edge: 8, shine: 4, reflect: 2, line: 64, bevel: 8, shafts: 8 });
/** 景深每个像素取的点数；泛光的层数 */
const DOF_TAPS = 48;
const BLOOM_LEVELS = 5;

const num = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const linear = (b: number) => (b / 255 <= 0.04045 ? b / 255 / 12.92 : ((b / 255 + 0.055) / 1.055) ** 2.4);
function rgb(out: Vector3, v: unknown, fallback: number): Vector3 {
  const n = typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : fallback;
  return out.set(linear((n >> 16) & 255), linear((n >> 8) & 255), linear(n & 255));
}
function triple(out: Vector3, v: unknown): Vector3 {
  if (v === undefined) return out.set(0, 0, 0);
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new TypeError('look vectors must be three finite numbers');
  return out.set(v[0] as number, v[1] as number, v[2] as number);
}

/** 一个合成当前的画面设置：从模板给的对象里抄出来并钳好（模板可以每帧改同一个对象） */
export class LookState {
  on = false;
  time = 0;
  sky = false;
  readonly top = new Vector3();
  readonly horizon = new Vector3();
  readonly ground = new Vector3();
  skyOpacity = 1;
  /** 太阳盘的半径（度）、光晕 */
  sunSize = 0;
  sunGlow = 0;
  /** 太阳那一侧天空的颜色；没给时 glow 为 false，只把太阳的颜色加上去 */
  glow = false;
  readonly glowColor = new Vector3();
  glowSize = 0.5;
  /** 地平线的颜色往上过渡的快慢 */
  curve = 0.55;
  clouds = 0;
  cloudBlocky = false;
  readonly cloudColor = new Vector3();
  readonly cloudShift = new Vector2();
  fog = 0;
  fogAuto = true;
  readonly fogColor = new Vector3();
  fogNear = 0;
  fogFar = 1;
  /** 近、中、远三层：颜色和浓淡；近、中两层离雾开始的地方多远。fogLayered 为 false 时是一种颜色的雾 */
  fogLayered = false;
  readonly fogStops = [new Vector4(), new Vector4(), new Vector4()];
  readonly fogSteps = new Vector2(1, 2);
  fogHeight = 0;
  fogBase = 0;
  fogScatter = 0;
  aperture = 0;
  focus = 0;
  bloom = 0;
  bloomThreshold = 1;
  bloomRadius = 0.6;
  motes = 0;
  moteCount = 0;
  moteSize = 3;
  moteSpread = 2400;
  moteSeed = 1;
  moteSquare = false;
  /** 拖长：微粒这么多秒里走过的路 */
  moteStretch = 0;
  /** 离镜头比这近就开始变淡，0 是不额外变淡 */
  moteNear = 0;
  readonly moteColor = new Vector3();
  readonly moteDrift = new Vector3();
  occlusion = 0;
  occlusionRadius = 60;
  edge = 0;
  edgeWidth = 3;
  /** 倒角亮边：强度、宽度（设计单位） */
  bevel = 0;
  bevelWidth = 2;
  /** 光柱：强度、走多远散掉大半、朝着光看时亮多少 */
  shafts = 0;
  shaftsDistance = 2000;
  shaftsForward = 0.4;
  /** 盔甲和物品的高光，lighting.ts 用 */
  shine = 0;
  /** 反光地面、水面，reflect.ts 用 */
  reflect: 'ground' | 'water' | null = null;
  reflectAmount = 0;
  reflectHeight = 0;
  reflectRoughness = 0;
  reflectRipple = 0;
  reflectRippleSize = 200;
  reflectSpeed = 1;
  readonly reflectColor = new Vector3();
  reflectClarity = 300;
  /** 描边的浓淡，0 是不画；look-lines.ts 用 */
  lines = 0;
  lineWidth = 2;
  readonly lineColor = new Vector3();
  /** 两个面的夹角（度）大过它才算折边 */
  lineAngle = 40;
  lineFade = 4000;
  /** 轮廓、折边、材质交界 */
  readonly lineOn = new Vector3(1, 1, 1);
  exposure = 1;
  warmth = 0;
  vignette = 0;
  soft = true;

  set(look: CompositionLook | null): void {
    if (look === null) {
      this.on = false;
      return;
    }
    if (typeof look !== 'object') throw new TypeError('setLook() expects an object or null');
    const { sky, fog, focus, bloom, motes, occlusion, edge, reflection, lines, bevel, shafts } = look;
    this.on = true;
    this.time = num(look.time, 0, -1e6, 1e6);
    this.sky = !!sky;
    // 没有天空时雾也可能要用地平线的颜色
    rgb(this.top, sky?.top, 0x78a7ff);
    rgb(this.horizon, sky?.horizon, 0xc0d8ff);
    if (sky?.ground === undefined) this.ground.copy(this.horizon);
    else rgb(this.ground, sky.ground, 0xc0d8ff);
    this.skyOpacity = num(sky?.opacity, 1, 0, 1);
    this.sunSize = num(sky?.sunSize, 0, 0, 45);
    this.sunGlow = num(sky?.sunGlow, 0, 0, 4);
    this.glow = sky?.glowColor !== undefined;
    rgb(this.glowColor, sky?.glowColor, 0xffd9a0);
    this.glowSize = num(sky?.glowSize, 0.5, 0, 1);
    this.curve = num(sky?.curve, 0.55, 0.1, 4);
    this.clouds = num(sky?.clouds, 0, 0, 1);
    this.cloudBlocky = sky?.cloudStyle === 'blocky';
    rgb(this.cloudColor, sky?.cloudColor, 0xffffff);
    this.cloudShift.set(num(sky?.cloudShift?.[0], 0, -1e6, 1e6), num(sky?.cloudShift?.[1], 0, -1e6, 1e6));
    this.fog = num(fog?.amount, 0, 0, 1);
    this.fogAuto = fog?.color === undefined;
    rgb(this.fogColor, fog?.color, 0xc0d8ff);
    this.fogNear = num(fog?.near, 0, 0, LOOK_LIMITS.distance);
    this.fogFar = Math.max(this.fogNear + 1, num(fog?.far, 8000, 1, LOOK_LIMITS.distance));
    const layers = fog?.layers;
    this.fogLayered = !!layers;
    if (layers) {
      const span = this.fogFar - this.fogNear;
      const near = num(layers.near?.distance, span * 0.2, 0, span);
      this.fogSteps.set(near, Math.max(near, num(layers.mid?.distance, span * 0.5, 0, span)));
      ([[layers.near, 0x7fb8b0, 0.2], [layers.mid, 0x9ed3cb, 0.55], [layers.far, 0xc4eae4, 1]] as const).forEach(([l, color, amount], i) => {
        const c = rgb(new Vector3(), l?.color, color);
        this.fogStops[i]!.set(c.x, c.y, c.z, num(l?.amount, amount, 0, 1));
      });
    }
    this.fogHeight = num(fog?.height, 0, 0, LOOK_LIMITS.distance);
    this.fogBase = num(fog?.base, 0, -LOOK_LIMITS.distance, LOOK_LIMITS.distance);
    this.fogScatter = num(fog?.scatter, 0, 0, 4);
    this.aperture = num(focus?.aperture, 0, 0, LOOK_LIMITS.aperture);
    this.focus = num(focus?.distance, 1000, 1, LOOK_LIMITS.distance);
    this.bloom = num(bloom?.strength, 0, 0, LOOK_LIMITS.bloom);
    this.bloomThreshold = num(bloom?.threshold, 1, 0, 64);
    this.bloomRadius = num(bloom?.radius, 0.6, 0, 1);
    this.motes = num(motes?.brightness, 0, 0, 64);
    this.moteCount = Math.round(num(motes?.count, 200, 0, LOOK_LIMITS.motes));
    this.moteSize = num(motes?.size, 3, 0.1, 200);
    this.moteSpread = num(motes?.spread, 2400, 10, LOOK_LIMITS.distance);
    this.moteSeed = Math.round(num(motes?.seed, 1, 0, 2 ** 31 - 1));
    this.moteSquare = motes?.shape === 'square';
    this.moteStretch = num(motes?.stretch, 0, 0, 2);
    this.moteNear = num(motes?.near, 0, 0, LOOK_LIMITS.distance);
    rgb(this.moteColor, motes?.color, 0xffe2b0);
    triple(this.moteDrift, motes?.drift);
    this.occlusion = num(occlusion?.strength, 0, 0, LOOK_LIMITS.occlusion);
    this.occlusionRadius = num(occlusion?.radius, 60, 1, 10_000);
    this.edge = num(edge?.strength, 0, 0, LOOK_LIMITS.edge);
    this.edgeWidth = num(edge?.width, 3, 0.1, 200);
    this.bevel = num(bevel?.strength, 0, 0, LOOK_LIMITS.bevel);
    this.bevelWidth = num(bevel?.width, 2, 0.1, 200);
    this.shafts = num(shafts?.strength, 0, 0, LOOK_LIMITS.shafts);
    this.shaftsDistance = num(shafts?.distance, 2000, 10, LOOK_LIMITS.distance);
    this.shaftsForward = num(shafts?.forward, 0.4, 0, 0.9);
    this.shine = num(look.shine, 0, 0, LOOK_LIMITS.shine);
    const kind = reflection?.kind === 'water' ? 'water' : 'ground';
    this.reflectAmount = num(reflection?.amount, 1, 0, LOOK_LIMITS.reflect);
    this.reflect = reflection && (kind === 'water' || this.reflectAmount > 0) ? kind : null;
    this.reflectHeight = num(reflection?.height, 0, -LOOK_LIMITS.distance, LOOK_LIMITS.distance);
    this.reflectRoughness = num(reflection?.roughness, REFLECT_DEFAULTS[kind].roughness, 0, 1);
    this.reflectRipple = num(reflection?.ripple, REFLECT_DEFAULTS[kind].ripple, 0, 1);
    this.reflectRippleSize = num(reflection?.rippleSize, 200, 1, 100_000);
    this.reflectSpeed = num(reflection?.rippleSpeed, 1, -20, 20);
    rgb(this.reflectColor, reflection?.color, 0x3f76e4);
    this.reflectClarity = num(reflection?.clarity, 300, 1, 100_000);
    this.lineOn.set(lines?.silhouette === false ? 0 : 1, lines?.crease === false ? 0 : 1, lines?.material === false ? 0 : 1);
    this.lines = lines && this.lineOn.lengthSq() > 0 ? num(lines.amount, 1, 0, 1) : 0;
    this.lineWidth = num(lines?.width, 2, 0.1, LOOK_LIMITS.line);
    rgb(this.lineColor, lines?.color, 0x000000);
    this.lineAngle = num(lines?.angle, 40, 1, 180);
    this.lineFade = num(lines?.fade, 4000, 0, LOOK_LIMITS.distance);
    this.exposure = 2 ** num(look.exposure, 0, -LOOK_LIMITS.exposure, LOOK_LIMITS.exposure);
    this.warmth = num(look.warmth, 0, -1, 1);
    this.vignette = num(look.vignette, 0, 0, 1);
    this.soft = look.tone !== 'clip';
  }

  get blurs(): boolean {
    return this.aperture > 0;
  }
  get floats(): boolean {
    return this.motes > 0 && this.moteCount > 0;
  }
}

// ---- 着色器 ----

const VERTEX = /* glsl */ `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
`;

// 深度 → 相机空间；正交相机也给一个 53° 的虚拟视角看天空，不然整片天空只有一个颜色
const VIEW = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform float uOrtho;
uniform vec2 uSize;
vec3 viewAt(vec2 uv, float depth) {
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}
vec3 skyRay(vec2 uv) {
  vec3 v = uOrtho > 0.5 ? vec3((uv.x * 2.0 - 1.0) * 0.5 * uSize.x / uSize.y, (uv.y * 2.0 - 1.0) * 0.5, -1.0) : viewAt(uv, 1.0);
  return normalize(mat3(uCamWorld) * normalize(v));
}
`;

const COC = /* glsl */ `
uniform float uFocus;
uniform float uAperture;
// 弥散圆半径（半分辨率像素）：对焦面前为负、后为正，随距离单调，所以也用来比前后
float cocAt(float dist) {
  return clamp(uAperture * (dist - uFocus) / max(dist, 1.0), -uAperture * 1.5, uAperture);
}
`;

const HASH = /* glsl */ `
uint hash(uvec3 p) {
  p = p * 1664525u + 1013904223u;
  p.x += p.y * p.z; p.y += p.z * p.x; p.z += p.x * p.y;
  p ^= p >> 16u;
  p.x += p.y * p.z; p.y += p.z * p.x; p.z += p.x * p.y;
  return p.x ^ p.z;
}
float rnd(ivec2 p, int k) { return float(hash(uvec3(uint(p.x + 65536), uint(p.y + 65536), uint(k))) >> 8u) / 16777215.0; }
`;

/** 三层雾：每两层之间平滑过渡，在各层的距离上正好是那一层的颜色和浓淡，看得出一层一层 */
const FOG_LAYERS = /* glsl */ `uniform vec4 uFogStops[3]; // 颜色、浓淡
uniform vec2 uFogSteps; // 近、中两层离雾开始的地方多远，远的一层在 uFogShape.y
vec4 fogLayer(float dist) {
  float d = dist - uFogShape.x;
  float last = uFogShape.y - uFogShape.x;
  vec4 c = mix(vec4(uFogStops[0].rgb, 0.0), uFogStops[0], smoothstep(0.0, max(uFogSteps.x, 1.0), d));
  c = mix(c, uFogStops[1], smoothstep(uFogSteps.x, max(uFogSteps.y, uFogSteps.x + 1.0), d));
  return mix(c, uFogStops[2], smoothstep(uFogSteps.y, max(last, uFogSteps.y + 1.0), d));
}
vec3 fogTone(vec3 dir, float mu, float dist) {
  return fogLayer(dist).rgb + uSunColor * uSun.z * uSun.w * (0.45 * pow(max(mu, 0.0), 3.0) + 0.6 * pow(max(mu, 0.0), 14.0));
}
float fogAt(float dist, float y0, float y1) {
  float k = fogLayer(dist).a;
  if (uFogShape.z > 0.0) {
    // 沿视线把随高度变薄的密度积分起来
    float a = clamp((y0 - uFogShape.w) / uFogShape.z, -1.0, 40.0);
    float b = clamp((y1 - uFogShape.w) / uFogShape.z, -1.0, 40.0);
    float g = b - a;
    k = 1.0 - pow(max(1.0 - k, 0.0), abs(g) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / g);
  }
  return uFog * k;
}
`;

/** 天空、云和雾：画背景和倒影共用 */
const SKY_UNIFORMS = /* glsl */ `uniform float uExposure;
uniform vec4 uGlow; // 太阳那一侧的颜色、多少
uniform vec2 uGlowShape; // 指数、地平线过渡的指数
uniform float uSky;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec4 uSun; // 盘半径（弧度）、光晕、雾里的散射、有没有太阳
uniform vec4 uCloud; // 多少、样式、平移
uniform vec3 uCloudColor;
uniform float uFog;
uniform float uFogAuto;
uniform vec3 uFogColor;
uniform vec4 uFogShape; // 近、远、高度、起点高度
`;
/** layered：近、中、远三层颜色的雾，算颜色时多要一个距离 */
const SKY = (layered = false) => /* glsl */ `float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  return mix(mix(rnd(c, 1), rnd(c + ivec2(1, 0), 1), f.x), mix(rnd(c + ivec2(0, 1), 1), rnd(c + ivec2(1, 1), 1), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3;
    a *= 0.5;
  }
  return s / 0.96875;
}
// 太阳那一侧：地平线附近换得多，天顶换得少
vec3 sunSide(vec3 c, float mu, float y) {
  return mix(c, uGlow.rgb, uGlow.a * uSun.w * pow(max(0.0, 0.5 + 0.5 * mu), uGlowShape.x) * (1.0 - 0.55 * clamp(y, 0.0, 1.0)));
}
vec3 gradient(vec3 dir, float mu) {
  return sunSide(dir.y >= 0.0 ? mix(uHorizon, uTop, pow(dir.y, uGlowShape.y)) : mix(uHorizon, uGround, min(1.0, pow(-dir.y, 0.5) * 1.6)), mu, dir.y);
}
vec3 halo(float mu) {
  float m = max(mu, 0.0);
  return uSunColor * uSun.y * uSun.w * (0.28 * pow(m, 5.0) + 0.5 * pow(m, 40.0) + 1.2 * pow(m, 400.0));
}
vec4 clouds(vec3 dir, float mu) {
  if (uCloud.x <= 0.0 || dir.y <= 0.005) return vec4(0.0);
  vec2 p = dir.xz / (dir.y + 0.16) + uCloud.zw;
  float edge = smoothstep(0.02, 0.2, dir.y);
  float d;
  float shade = 1.0;
  if (uCloud.y > 0.5) {
    // 方块云：一格一格的云片，朝太阳的反方向错开一点再取一次当作云的侧面
    vec2 q = p * 3.5;
    float cut = 1.0 - uCloud.x * 0.75;
    float a = step(cut, 0.55 * fbm(floor(q) * 0.23) + 0.45 * rnd(ivec2(floor(q)), 2));
    vec2 q2 = q - vec2(0.0, 0.22);
    float b = step(cut, 0.55 * fbm(floor(q2) * 0.23) + 0.45 * rnd(ivec2(floor(q2)), 2));
    d = max(a, b) * 0.85;
    shade = a > 0.5 ? 1.0 : 0.78;
  } else {
    // 拉长的薄云：先扭一下坐标，再沿一个方向拉长
    vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * p;
    vec2 w = vec2(fbm(q * 0.9 + 3.1), fbm(q * 0.9 + 41.7)) - 0.5;
    float n = fbm(vec2(q.x * 0.75, q.y * 2.4) + w * 1.9);
    float fine = fbm(vec2(q.x * 3.0, q.y * 11.0) + w * 5.0);
    float cut = mix(0.78, 0.3, uCloud.x);
    d = smoothstep(cut, cut + 0.34, n * 0.8 + fine * 0.2) * mix(0.55, 0.95, uCloud.x);
    shade = 0.92 + 0.16 * fine;
  }
  vec3 c = uCloudColor * shade * (1.0 + uSunColor * uSun.w * 0.55 * pow(max(mu, 0.0), 6.0));
  return vec4(c, d * edge);
}
${layered ? FOG_LAYERS : /* glsl */ `vec3 fogTone(vec3 dir, float mu) {
  vec3 base = uFogAuto > 0.5 ? mix(sunSide(uHorizon, mu, 0.0), gradient(dir, mu), 0.35) + halo(mu) * 0.5 : uFogColor;
  return base + uSunColor * uSun.z * uSun.w * (0.45 * pow(max(mu, 0.0), 3.0) + 0.6 * pow(max(mu, 0.0), 14.0));
}
float fogAt(float dist, float y0, float y1) {
  float k = max(0.0, dist - uFogShape.x) / (uFogShape.y - uFogShape.x) * 1.8;
  float depth = k * k;
  if (uFogShape.z > 0.0) {
    // 沿视线把随高度变薄的密度积分起来
    float a = clamp((y0 - uFogShape.w) / uFogShape.z, -1.0, 40.0);
    float b = clamp((y1 - uFogShape.w) / uFogShape.z, -1.0, 40.0);
    float g = b - a;
    depth *= abs(g) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / g;
  }
  return uFog * (1.0 - exp(-depth));
}
`}`;

/**
 * 高质量渲染（docs/path-tracing.md）用的几种：'traced' 的颜色是路径追踪画好的，已经有虚化和天空，只在清楚的地方加边缘亮边，再盖上雾；'fog' 只画雾（预乘），
 * 有景深时先按深度虚化一遍再给 'traced' 盖，不然虚化的边缘上雾是硬边；'view' 只画镜头看到的天空；'around' 画四面八方的天空（等距柱状，没有太阳盘和雾）
 */
type AirKind = 'scene' | 'traced' | 'fog' | 'view' | 'around';
const AIR = (dof: boolean, ao: boolean, edge: boolean, kind: AirKind = 'scene', shafts = false, layered = false) => /* glsl */ `${HEAD}
uniform sampler2D tColor;
${kind === 'traced' && dof ? 'uniform sampler2D tFog;\n' : ''}${VIEW}${COC}${HASH}${SURFACE(ao, edge)}${shafts ? SHAFTS_AT : ''}
${SKY_UNIFORMS}layout(location = 0) out vec4 outColor;
${dof ? 'layout(location = 1) out vec4 outCoc;' : ''}

${SKY(layered)}void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uSize;
${kind === 'view' || kind === 'around' ? '  vec4 c = vec4(0.0);\n  float depth = 1.0;' : '  vec4 c = texelFetch(tColor, at, 0);\n  float depth = texelFetch(tDepth, at, 0).r;'}
  bool hit = depth < 1.0;
  vec3 view = viewAt(uv, depth);
  vec3 dir = skyRay(uv);
${kind === 'around' ? '  vec2 a = (uv - 0.5) * vec2(6.28318530718, 3.14159265359);\n  dir = vec3(cos(a.x) * cos(a.y), sin(a.y), sin(a.x) * cos(a.y));\n' : ''}  float mu = dot(dir, uSunDir);
  float dist = uOrtho > 0.5 ? -view.z : length(view);
${ao ? '  if (hit) c.rgb = occlude(c.rgb, at, view);\n' : ''}${edge && kind === 'scene' ? '  if (hit) c.rgb += edgeLight(c.rgb, at, view) * c.a;\n' : ''}${edge && kind === 'traced' ? `  if (hit) {
    float eye = uOrtho > 0.5 ? (uCamWorld * vec4(view.xy, 0.0, 1.0)).y : uCamWorld[3].y;
    float clear = 1.0 - smoothstep(0.35, 1.3, abs(cocAt(-view.z)));
    c.rgb += edgeLight(c.rgb, at, view) * c.a * clear * (1.0 - fogAt(dist, eye, (uCamWorld * vec4(view, 1.0)).y));
  }
` : ''}${kind === 'fog' ? `  c = vec4(0.0);
  if (hit) {
    float y0 = uOrtho > 0.5 ? (uCamWorld * vec4(view.xy, 0.0, 1.0)).y : uCamWorld[3].y;
    c.a = fogAt(dist, y0, (uCamWorld * vec4(view, 1.0)).y);
    c.rgb = fogTone(dir, mu${layered ? ', dist' : ''}) * c.a;
  }
` : ''}${kind === 'traced' && dof ? '  vec4 fog = texelFetch(tFog, at, 0);\n  c.rgb = c.rgb * (1.0 - fog.a) + fog.rgb;\n' : ''}${kind === 'traced' && dof && shafts ? '  c.a = max(c.a, min(1.0, max(fog.r, max(fog.g, fog.b))));\n' : ''}  if (${kind === 'fog' || (kind === 'traced' && dof) ? 'false' : 'hit'} && uFog > 0.0) {
    float y0 = uOrtho > 0.5 ? (uCamWorld * vec4(view.xy, 0.0, 1.0)).y : uCamWorld[3].y;
    c.rgb = mix(c.rgb, fogTone(dir, mu${layered ? ', dist' : ''}) * c.a, fogAt(dist, y0, (uCamWorld * vec4(view, 1.0)).y));
  }
  if (uSky > 0.0 && c.a < 1.0) {
    vec3 sky = gradient(dir, mu) + halo(mu);
    vec4 cl = clouds(dir, mu);
    if (${kind === 'around' ? 'false' : 'true'} && uSun.x > 0.0 && uSun.w > 0.0) {
      float r = acos(clamp(mu, -1.0, 1.0));
      sky += uSunColor * 9.0 * (1.0 - smoothstep(uSun.x * 0.94, uSun.x * 1.06, r)) * (1.0 - cl.a * 0.6) * step(-0.02, dir.y);
    }
    sky = mix(sky, cl.rgb + halo(mu) * 0.7, cl.a);
    // 地平线附近的天空也在雾里，远处的方块化进去时没有接缝
    if (uFog > 0.0) sky = mix(sky, fogTone(dir, mu${layered ? ', 1e9' : ''}), uFog * ${layered ? 'uFogStops[2].a * ' : ''}exp(-max(dir.y, 0.0) * 9.0));
    float k = uSky * (1.0 - c.a);
    c = vec4(c.rgb + sky * k, c.a + k);
  }
${!shafts || (kind === 'traced' && dof) ? '' : `  vec3 beam = shaftsAt(at, -view.z);
  c = vec4(c.rgb + beam, ${kind === 'fog' ? 'c.a' : 'max(c.a, min(1.0, c.a + max(beam.r, max(beam.g, beam.b))))'});
`}  outColor = vec4(c.rgb * uExposure, c.a);
${dof ? '  outCoc = vec4(hit ? cocAt(-view.z) : uAperture);' : ''}
}`;

/** 景深第一步：缩到一半。颜色按清晰的程度加权，免得清晰的边渗进模糊的背景 */
const HALF_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tColor;
uniform sampler2D tCoc;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outCoc;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 2;
  ivec2 top = textureSize(tColor, 0) - 1;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  float far = -1e6;
  float near = 1e6;
  for (int i = 0; i < 4; i++) {
    ivec2 p = min(at + ivec2(i & 1, i >> 1), top);
    float c = texelFetch(tCoc, p, 0).r;
    float w = 0.05 + min(1.0, abs(c));
    sum += texelFetch(tColor, p, 0) * w;
    total += w;
    far = max(far, c);
    near = min(near, c);
  }
  outColor = sum / total;
  outCoc = vec4(near < -1.0 ? near : far);
}`;

/** 景深第二步：螺旋形取点。后面的东西不会糊到对焦的东西上，前面的糊会盖住后面 */
const GATHER_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tColor;
uniform sampler2D tCoc;
uniform float uAperture;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outCoc;
void main() {
  vec2 inv = 1.0 / vec2(textureSize(tColor, 0));
  vec2 uv = gl_FragCoord.xy * inv;
  float centre = textureLod(tCoc, uv, 0.0).r;
  float mine = abs(centre);
  vec4 sum = textureLod(tColor, uv, 0.0);
  float total = 1.0;
  float cover = 0.0;
  float radius = uAperture * 1.5;
  for (int i = 1; i <= ${DOF_TAPS}; i++) {
    float r = radius * sqrt(float(i) / ${DOF_TAPS}.0);
    float a = float(i) * 2.39996323;
    vec2 p = uv + vec2(cos(a), sin(a)) * r * inv;
    float c = textureLod(tCoc, p, 0.0).r;
    float size = abs(c);
    if (c > centre) size = min(size, mine * 2.0);
    float m = smoothstep(r - 1.0, r + 1.0, size);
    sum += mix(sum / total, textureLod(tColor, p, 0.0), m);
    total += 1.0;
    if (c < centre - 1.0 && c < -0.5) cover += m;
  }
  outColor = sum / total;
  outCoc = vec4(clamp(cover * 2.5 / ${DOF_TAPS}.0, 0.0, 1.0));
}`;

// shaped：方的、拖长的或近处淡出的。圆点走原来的写法，画面逐字节不变
const MOTE_VERTEX = (shaped: boolean) => /* glsl */ `
precision highp float;
precision highp int;
in vec3 position;
in float mote;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
${HASH}
${COC}
uniform vec3 uEye;
uniform vec3 uDrift;
uniform float uTime;
uniform float uSpread;
uniform float uMoteSize;
uniform int uSeed;
uniform vec2 uHalf; // 半分辨率缓冲的尺寸
uniform float uUnit; // 正交相机：一个设计单位几个像素
${shaped ? 'uniform float uNear;\nuniform float uSquare;\nuniform float uStretch;\nout vec2 vCore;' : ''}
out vec2 vAt;
out float vGain;
out float vDist;
out float vRadius;
void main() {
  int id = int(mote + 0.5);
  float a = rnd(ivec2(id, uSeed & 65535), 11);
  float b = rnd(ivec2(id, uSeed & 65535), 12);
  float c = rnd(ivec2(id, uSeed & 65535), 13);
  float d = rnd(ivec2(id, uSeed & 65535), 14);
  vec3 p = vec3(a, b, c) * uSpread + uDrift * uTime * (0.5 + d);
  p += uSpread * 0.012 * vec3(sin(uTime * (0.4 + a) + 6.28 * b), sin(uTime * (0.3 + b) + 6.28 * c), cos(uTime * (0.35 + c) + 6.28 * a));
  // 以镜头为中心的一个箱子里来回绕，镜头走到哪里都有
  vec3 off = mod(p - uEye + uSpread * 0.5, uSpread) - uSpread * 0.5;
  vec4 view = viewMatrix * vec4(uEye + off, 1.0);
  vDist = -view.z;
  vec4 clip = projectionMatrix * view;
  float scale = projectionMatrix[3][3] > 0.5 ? uUnit : projectionMatrix[1][1] * uHalf.y * 0.5 / max(vDist, 1.0);
  float size = uMoteSize * (0.5 + d) * 0.5 * scale;
  // 失焦的微粒摊开成光斑，总亮度不变
  float r = max(0.8, size) + abs(cocAt(vDist)) * step(0.001, uAperture);
  vGain = min(1.0, size * size * 1.3 / (r * r)) * (0.55 + 0.45 * sin(uTime * (1.0 + 2.0 * c) + 6.28 * d));
  vec3 rim = abs(off) / (uSpread * 0.5);
  vGain *= 1.0 - smoothstep(0.8, 1.0, max(rim.x, max(rim.y, rim.z)));
  vGain *= smoothstep(uMoteSize * 4.0, uMoteSize * 20.0, vDist);
${shaped ? `  if (uNear > 0.0) vGain *= smoothstep(uNear * 0.25, uNear, vDist);
  // 前后各走半程，投到画面上连成一条；失焦摊开的那一圈总是圆角
  vec3 way = uDrift * (0.5 + d) * uStretch * 0.5;
  vec4 tail = viewMatrix * vec4(uEye + off - way, 1.0);
  vec4 head = viewMatrix * vec4(uEye + off + way, 1.0);
  bool behind = projectionMatrix[3][3] < 0.5 && max(tail.z, head.z) > -max(1.0, uNear * 0.1);
  vec4 a4 = projectionMatrix * tail;
  vec4 b4 = projectionMatrix * head;
  vec2 from = a4.xy / a4.w * uHalf * 0.5;
  vec2 line = b4.xy / b4.w * uHalf * 0.5 - from;
  float len = behind ? 0.0 : length(line);
  if (behind && uStretch > 0.0) vGain = 0.0;
  vec2 along = len > 0.001 ? line / len : vec2(1.0, 0.0);
  float half_ = min(len * 0.5, 2000.0);
  float solid = uSquare > 0.5 ? max(0.8, size) - 0.5 : 0.0;
  r = min(r + 0.5, 160.0 + solid);
  vCore = vec2(half_ + solid, solid);
  vAt = position.xy * vec2(half_ + r, r);
  vRadius = r - solid;
  vec2 centre = len > 0.001 ? from + line * 0.5 : clip.xy / clip.w * uHalf * 0.5;
  vec2 pixel = centre + along * vAt.x + vec2(-along.y, along.x) * vAt.y;
  gl_Position = vDist > 0.0 && vGain > 0.0 ? vec4(pixel / uHalf * 2.0 * clip.w, clip.zw) : vec4(2.0, 2.0, 2.0, 1.0);
}` : `  r = min(r + 0.5, 160.0);
  vAt = position.xy;
  vRadius = r;
  // 镜头后面和看不见的挪到画面外
  gl_Position = vDist > 0.0 && vGain > 0.0 ? clip + vec4(position.xy * r / uHalf * 2.0 * clip.w, 0.0, 0.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`}`;

const MOTE_FRAGMENT = (shaped: boolean) => /* glsl */ `${HEAD}
${VIEW}
uniform vec3 uMoteColor;
uniform vec2 uHalf;
in vec2 vAt;
in float vGain;
in float vDist;
in float vRadius;
${shaped ? 'in vec2 vCore;' : ''}
out vec4 outColor;
void main() {
  float r = ${shaped ? 'length(max(abs(vAt) - vCore, 0.0))' : 'length(vAt) * vRadius'};
  float k = 1.0 - smoothstep(vRadius - 1.0, vRadius, r);
  float depth = texelFetch(tDepth, min(ivec2(gl_FragCoord.xy) * 2, textureSize(tDepth, 0) - 1), 0).r;
  if (depth < 1.0 && -viewAt(gl_FragCoord.xy / uHalf, depth).z < vDist) discard;
  outColor = vec4(uMoteColor, 1.0) * k * vGain;
}`;

// 天空 / 雾之后的画面、景深、微粒合在一起；泛光和最后一步都从这里取
const COMBINED = (dof: boolean, motes: boolean) => /* glsl */ `
uniform sampler2D tColor;
${dof ? 'uniform sampler2D tCoc;\nuniform sampler2D tBlur;\nuniform sampler2D tCover;\nuniform vec2 uHalfInv;' : ''}
${motes ? 'uniform sampler2D tMotes;' : ''}
vec4 combined(vec2 uv) {
  vec4 c = textureLod(tColor, uv, 0.0);
${dof ? `  float k = max(smoothstep(0.35, 1.3, abs(textureLod(tCoc, uv, 0.0).r)), textureLod(tCover, uv, 0.0).r);
  if (k > 0.0) {
    vec4 b = textureLod(tBlur, uv, 0.0) * 0.4;
    float s = 1.0 + 0.07 * abs(textureLod(tCoc, uv, 0.0).r);
    b += (textureLod(tBlur, uv + vec2(s, 0.4) * uHalfInv, 0.0) + textureLod(tBlur, uv - vec2(s, 0.4) * uHalfInv, 0.0)
        + textureLod(tBlur, uv + vec2(-0.4, s) * uHalfInv, 0.0) + textureLod(tBlur, uv - vec2(-0.4, s) * uHalfInv, 0.0)) * 0.15;
    c = mix(c, b, k);
  }` : ''}
${motes ? '  vec4 m = textureLod(tMotes, uv, 0.0);\n  c = vec4(c.rgb + m.rgb, max(c.a, min(1.0, c.a + m.a)));' : ''}
  return c;
}
`;

const BRIGHT_FRAGMENT = (dof: boolean, motes: boolean) => /* glsl */ `${HEAD}
${COMBINED(dof, motes)}
uniform vec2 uInv;
uniform float uThreshold;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 c = combined(uv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * 0.5 * uInv);
    float l = max(c.r, max(c.g, c.b));
    // 阈值附近平滑地起来，亮度慢慢变时不会突然出现；很亮的点封顶
    float knee = uThreshold * 0.4 + 1e-4;
    float s = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
    float k = max(s * s / (4.0 * knee), l - uThreshold) / max(l, 1e-4);
    sum += min(c * max(k, 0.0), vec4(12.0));
  }
  outColor = sum * 0.25;
}`;

const DOWN_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tMap;
uniform vec2 uInv;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec4 s = textureLod(tMap, uv, 0.0) * 4.0;
  vec2 o = uInv * 0.5;
  s += textureLod(tMap, uv + o, 0.0) + textureLod(tMap, uv - o, 0.0) + textureLod(tMap, uv + vec2(o.x, -o.y), 0.0) + textureLod(tMap, uv - vec2(o.x, -o.y), 0.0);
  outColor = s / 8.0;
}`;

const TENT = /* glsl */ `
vec4 tent(sampler2D map, vec2 uv) {
  vec2 o = 1.0 / vec2(textureSize(map, 0));
  vec4 s = textureLod(map, uv, 0.0) * 4.0;
  s += (textureLod(map, uv + vec2(o.x, 0.0), 0.0) + textureLod(map, uv - vec2(o.x, 0.0), 0.0) + textureLod(map, uv + vec2(0.0, o.y), 0.0) + textureLod(map, uv - vec2(0.0, o.y), 0.0)) * 2.0;
  s += textureLod(map, uv + o, 0.0) + textureLod(map, uv - o, 0.0) + textureLod(map, uv + vec2(o.x, -o.y), 0.0) + textureLod(map, uv - vec2(o.x, -o.y), 0.0);
  return s / 16.0;
}
`;

const UP_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tMap;
uniform vec2 uInv;
uniform float uGain;
out vec4 outColor;
${TENT}
void main() { outColor = tent(tMap, gl_FragCoord.xy * uInv) * uGain; }`;

/** 高质量渲染：虚化过的雾合回原来的大小 */
const FOG_FRAGMENT = /* glsl */ `${HEAD}
${COMBINED(true, false)}
uniform vec2 uInv;
out vec4 outColor;
void main() { outColor = combined(gl_FragCoord.xy * uInv); }`;

const FINAL_FRAGMENT = (dof: boolean, motes: boolean, bloom: boolean) => /* glsl */ `${HEAD}
${COMBINED(dof, motes)}${HASH}
${bloom ? `uniform sampler2D tBloom;\nuniform float uBloom;\n${TENT}` : ''}
uniform vec2 uInv;
uniform float uWarmth;
uniform float uVignette;
uniform float uSoft;
uniform float uGrain;
out vec4 outColor;
// 只压 0.8 以上的高光，平常的颜色原样不变；越亮越往白靠，不会剪成一块纯色
vec3 soften(vec3 c) {
  float peak = max(c.r, max(c.g, c.b));
  if (peak <= 0.8) return c;
  float p = 1.0 - 0.04 / (peak - 0.6);
  c *= p / peak;
  return mix(vec3(p), c, 1.0 / (0.12 * (peak - p) + 1.0));
}
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec4 c = combined(uv);
${bloom ? '  vec4 b = tent(tBloom, uv) * uBloom;\n  c = vec4(c.rgb + b.rgb, max(c.a, min(1.0, c.a + b.a)));' : ''}
  if (c.a > 0.0) {
    vec3 s = c.rgb / c.a;
    if (uWarmth != 0.0) {
      vec3 w = vec3(1.0 + 0.32 * uWarmth, 1.0 + 0.02 * uWarmth, 1.0 - 0.36 * uWarmth);
      s *= w / dot(w, vec3(0.2126, 0.7152, 0.0722));
    }
    vec2 q = (uv - 0.5) * vec2(1.0, 0.85);
    s *= 1.0 - uVignette * smoothstep(0.12, 0.52, dot(q, q) * 1.45);
    if (uSoft > 0.5) s = soften(s);
    // 天空的渐变很平缓，8 位输出会看见一圈圈的色带：加不到 1/255 的固定噪点（只看像素位置）
    if (uGrain > 0.0) s += (rnd(ivec2(gl_FragCoord.xy), 31) - 0.5) * uGrain * (0.35 + 1.6 * sqrt(max(s, vec3(0.0))));
    c.rgb = max(s, vec3(0.0)) * c.a;
  }
  outColor = c;
}`;

/** 微粒的四边形 */
function moteGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('mote', new InstancedBufferAttribute(Float32Array.from({ length: LOOK_LIMITS.motes }, (_, i) => i), 1));
  return g;
}

interface Targets {
  key: string;
  air: WebGLRenderTarget;
  half: WebGLRenderTarget | null;
  blur: WebGLRenderTarget | null;
  motes: WebGLRenderTarget | null;
  /** 高质量渲染里虚化过的雾 */
  fog: WebGLRenderTarget | null;
  /** 遮蔽：算的一张、平均过的一张 */
  ao: [WebGLRenderTarget, WebGLRenderTarget] | null;
  /** 光柱：错开取样的一张、平均过的一张 */
  shafts: [WebGLRenderTarget, WebGLRenderTarget] | null;
  bloom: WebGLRenderTarget[];
  /** 折成合成缓冲像素（每像素 12 字节）的显存 */
  pixels: number;
}

/** 计入 Compositor 的显存上限 */
export interface LookBudget {
  reserve(pixels: number): void;
  add(pixels: number): void;
}

const halfOf = (n: number) => Math.max(1, Math.ceil(n / 2));

/** 这些设置在 w × h 的缓冲上要多少显存（折成每像素 12 字节的合成缓冲像素） */
interface Parts { dof: boolean; motes: boolean; bloom: boolean; ao: boolean; fog?: boolean; shafts?: boolean }
export function lookPixels(w: number, h: number, on: Parts): number {
  const half = halfOf(w) * halfOf(h);
  let bytes = w * h * (on.dof ? 10 : 8);
  if (on.dof) bytes += half * 20;
  if (on.motes) bytes += half * 8;
  if (on.fog) bytes += w * h * 8;
  if (on.ao) bytes += half * 2;
  if (on.shafts) bytes += half * 16;
  if (on.bloom) bytes += half * 0.25 * 1.34 * 8;
  return Math.ceil(bytes / 12);
}

/** 画反光面之前抄下来的颜色和深度，加一张倒影 */
const COPY_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tColor;
uniform sampler2D tDepth;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepth;
void main() {
  outColor = texelFetch(tColor, ivec2(gl_FragCoord.xy), 0);
  outDepth = vec4(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r);
}`;
const PLAIN_COPY_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D tColor;
layout(location = 0) out vec4 outColor;
void main() { outColor = texelFetch(tColor, ivec2(gl_FragCoord.xy), 0); }`;
const MIRROR_OPTIONS = { type: HalfFloatType, format: RGBAFormat, stencilBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter } as const;
/** 倒影贴图，带深度 */
function mirrorMap(w: number, h: number): WebGLRenderTarget {
  const map = new WebGLRenderTarget(w, h, MIRROR_OPTIONS);
  map.depthTexture = new DepthTexture(w, h, UnsignedIntType);
  map.depthTexture.minFilter = map.depthTexture.magFilter = NearestFilter;
  return map;
}
const REFLECT_FRAGMENT = (added: boolean, layered: boolean) => /* glsl */ `${HEAD}
uniform sampler2D tColor;
${VIEW}${HASH}${SKY_UNIFORMS}layout(location = 0) out vec4 outColor;
${SKY(layered)}${REFLECT_MAIN(added, layered)}`;

/** 用过 LightRig.values() 的一步画完：不留阴影贴图的引用 */
function dropShadows(m: RawShaderMaterial): void {
  for (const k of ['uLitShadow', 'uLitPtShadow', 'uLitArShadow']) if (m.uniforms[k]) m.uniforms[k].value = null;
}

export class LookRig {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mesh: Mesh;
  private readonly moteScene = new Scene();
  private readonly moteMesh: Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  private readonly moteMaterials: readonly [plain: RawShaderMaterial, shaped: RawShaderMaterial];
  private readonly materials = new Map<string, RawShaderMaterial>();
  private targets: Targets | null = null;
  private blank: WebGLRenderTarget | null = null;
  private readonly mirror = new MirrorView();
  private mirrors: { map: WebGLRenderTarget; copy: WebGLRenderTarget; bare: WebGLRenderTarget | null; pixels: number } | null = null;
  private lineTarget: { rt: WebGLRenderTarget; pixels: number } | null = null;
  private bevelTarget: { rt: WebGLRenderTarget; pixels: number } | null = null;
  private readonly invProj = new Matrix4();
  private readonly sunDir = new Vector3();
  private readonly sunColor = new Vector3();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly budget: LookBudget,
  ) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new Mesh(g);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    const u = (value: unknown): IUniform => ({ value });
    const mote = (shaped: boolean) =>
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: MOTE_VERTEX(shaped),
        fragmentShader: MOTE_FRAGMENT(shaped),
        uniforms: {
          tDepth: u(null), uInvProj: u(this.invProj), uCamWorld: u(new Matrix4()), uOrtho: u(0), uSize: u(new Vector2()),
          uFocus: u(1), uAperture: u(0), uEye: u(new Vector3()), uDrift: u(new Vector3()), uTime: u(0), uSpread: u(1), uMoteSize: u(1),
          uSeed: u(1), uHalf: u(new Vector2()), uUnit: u(1), uMoteColor: u(new Vector3()),
          ...(shaped ? { uNear: u(0), uSquare: u(0), uStretch: u(0) } : {}),
        },
        blending: AdditiveBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
    this.moteMaterials = [mote(false), mote(true)];
    this.moteMesh = new Mesh(moteGeometry(), this.moteMaterials[0]);
    this.moteMesh.frustumCulled = false;
    this.moteScene.add(this.moteMesh);
  }

  private material(key: string, fragment: () => string, additive = false): RawShaderMaterial {
    let m = this.materials.get(key);
    if (!m) {
      m = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: fragment(),
        uniforms: {},
        ...(additive ? { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor } : { blending: NoBlending }),
        depthTest: false,
        depthWrite: false,
      });
      this.materials.set(key, m);
    }
    return m;
  }

  private pass(target: WebGLRenderTarget, material: RawShaderMaterial, values: Record<string, unknown>): void {
    const u = material.uniforms;
    for (const k in values) {
      if (u[k]) u[k].value = values[k];
      else {
        u[k] = { value: values[k] };
        material.uniformsNeedUpdate = true;
      }
    }
    this.mesh.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private prepare(w: number, h: number, on: Parts): Targets {
    const key = `${w}x${h}${on.dof ? 'd' : ''}${on.motes ? 'm' : ''}${on.bloom ? 'b' : ''}${on.ao ? 'o' : ''}${on.fog ? 'f' : ''}${on.shafts ? 's' : ''}`;
    if (this.targets?.key === key) return this.targets;
    this.freeTargets();
    const pixels = lookPixels(w, h, on);
    this.budget.reserve(pixels);
    const make = (tw: number, th: number, withCoc = false): WebGLRenderTarget => {
      const rt = new WebGLRenderTarget(tw, th, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter, count: withCoc ? 2 : 1 });
      if (withCoc) rt.textures[1]!.format = RedFormat;
      return rt;
    };
    const mask = () => new WebGLRenderTarget(halfOf(w), halfOf(h), { type: UnsignedByteType, format: RedFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
    const hw = halfOf(w);
    const hh = halfOf(h);
    const bloom: WebGLRenderTarget[] = [];
    if (on.bloom) for (let i = 0, bw = halfOf(hw), bh = halfOf(hh); i < BLOOM_LEVELS; i++, bw = halfOf(bw), bh = halfOf(bh)) bloom.push(make(bw, bh));
    this.targets = {
      key,
      air: make(w, h, on.dof),
      half: on.dof ? make(hw, hh, true) : null,
      blur: on.dof ? make(hw, hh, true) : null,
      motes: on.motes ? make(hw, hh) : null,
      fog: on.fog ? make(w, h) : null,
      ao: on.ao ? [mask(), mask()] : null,
      shafts: on.shafts ? [make(hw, hh), make(hw, hh)] : null,
      bloom,
      pixels,
    };
    this.budget.add(pixels);
    return this.targets;
  }

  /**
   * rt 里是刚画好的场景（带深度贴图），处理完写回 rt。unit 是一个设计单位几个缓冲像素。
   * shaded：场景是光影包画的，'sky' 时它连天空也画了。包自己有的雾、遮蔽不再加；太阳由光影的游戏时间决定，和场景的平行光不是一个方向，
   * 所以边缘亮边、太阳盘和光晕也不画。包的输出已经做过色调映射，高光不再压一次。
   * traced：rt 里的颜色是路径追踪画的（已经有天空和景深），深度仍是实时画的。lights 是 LightRig.values()，画光柱用
   */
  render(rt: WebGLRenderTarget, depth: Texture, camera: Camera, s: LookState, light: LightState | null, unit: number, shadow: SunShadow | null = null, shaded: false | 'sky' | 'noSky' = false, traced = false, lights: Record<string, unknown> | null = null): void {
    const beams = s.shafts > 0 && lights !== null && light?.on === true && !shaded;
    const haze = traced && (s.fog > 0 || beams) && s.blurs;
    const on = { dof: haze || (s.blurs && !traced), fog: haze, motes: s.floats, bloom: s.bloom > 0, ao: s.occlusion > 0 && !shaded && !traced, shafts: beams };
    const sky = s.sky && shaded !== 'sky' && !traced;
    const { width: w, height: h } = rt;
    const T = this.prepare(w, h, on);
    const { renderer } = this;
    this.invProj.copy(camera.projectionMatrixInverse);
    const ortho = camera.projectionMatrix.elements[15] === 1;
    const sun = this.aim(shaded ? null : light);
    const aperture = (s.aperture * unit) / 2;
    const size = new Vector2(w, h);
    const view = { tDepth: depth, uInvProj: this.invProj, uCamWorld: camera.matrixWorld, uOrtho: ortho ? 1 : 0, uSize: size };
    // 离镜头 1 远处（正交相机是哪里都一样）一个设计单位几个像素
    const scale = (camera.projectionMatrix.elements[5]! * h) / 2;
    const edge = s.edge > 0 && sun >= 0;
    const surface: Record<string, unknown> = {};
    if (T.ao) {
      const reach = new Vector3(s.occlusionRadius, scale, ortho ? 1 : 0);
      this.pass(T.ao[0], this.material('ao', () => AO_FRAGMENT(HEAD, VIEW)), { ...view, uReach: reach });
      this.pass(T.ao[1], this.material('aoBlur', () => AO_BLUR_FRAGMENT(HEAD, VIEW)), { ...view, uReach: reach, tAo: T.ao[0].texture });
      Object.assign(surface, { tAo: T.ao[1].texture, uAo: s.occlusion });
    }
    if (T.shafts) {
      const m = this.material('shafts', () => SHAFTS_FRAGMENT(HEAD, VIEW));
      this.pass(T.shafts[0], m, { ...lights, ...view, uShafts: new Vector3(s.shafts, s.shaftsDistance, s.shaftsForward) });
      dropShadows(m);
      this.pass(T.shafts[1], this.material('shaftsBlur', () => SHAFTS_BLUR_FRAGMENT(HEAD, VIEW)), { ...view, tShafts: T.shafts[0].texture });
      surface.tShafts = T.shafts[1].texture;
    }
    if (edge)
      Object.assign(surface, {
        uEdge: new Vector4(s.edge, s.edgeWidth, scale, ortho ? 1 : 0),
        uEdgeLight: light!.dirColor[sun]!,
        uEdgeSun: this.sunDir.clone().transformDirection(camera.matrixWorldInverse),
        tShadow: shadow?.map ?? this.noShadow(),
        uShadowMatrix: shadow?.matrix ?? new Matrix4(),
        uShadowTexel: shadow?.texel ?? 0,
        uShadowed: shadow ? 1 : 0,
      });
    const air = {
      ...surface,
      ...view,
      tColor: rt.texture,
      uFocus: s.focus,
      uAperture: aperture,
      uExposure: s.exposure,
      uSky: sky ? s.skyOpacity : 0,
      ...this.air(s, sun),
      uFog: shaded ? 0 : s.fog,
    };
    const source: Record<string, unknown> = { tColor: T.air.texture };
    const blur = () => {
      this.pass(T.half!, this.material('half', () => HALF_FRAGMENT), { tColor: T.air.textures[0], tCoc: T.air.textures[1] });
      this.pass(T.blur!, this.material('gather', () => GATHER_FRAGMENT), { tColor: T.half!.textures[0], tCoc: T.half!.textures[1], uAperture: aperture });
      return { tCoc: T.air.textures[1], tBlur: T.blur!.textures[0], tCover: T.blur!.textures[1], uHalfInv: new Vector2(1 / T.blur!.width, 1 / T.blur!.height) };
    };
    if (haze) {
      this.pass(T.air, this.material(`fog${beams}${s.fogLayered}`, () => AIR(true, false, false, 'fog', beams, s.fogLayered)), { ...air, uSky: 0, uExposure: 1 });
      this.pass(T.fog!, this.material('fogBlur', () => FOG_FRAGMENT), { ...source, ...blur(), uInv: new Vector2(1 / w, 1 / h) });
    }
    this.pass(T.air, this.material(`air${on.dof}${on.ao}${edge}${traced}${beams}${s.fogLayered}`, () => AIR(on.dof, on.ao, edge, traced ? 'traced' : 'scene', beams, s.fogLayered)), haze ? { ...air, tFog: T.fog!.texture } : air);
    const dof = on.dof && !traced;
    if (dof) Object.assign(source, blur());
    if (on.motes) {
      const m = T.motes!;
      const values: Record<string, unknown> = {
        ...view, uFocus: s.focus, uAperture: aperture, uDrift: s.moteDrift, uTime: s.time, uSpread: s.moteSpread, uMoteSize: s.moteSize, uSeed: s.moteSeed,
        uHalf: new Vector2(m.width, m.height), uUnit: unit / 2, uMoteColor: s.moteColor.clone().multiplyScalar(s.motes * s.exposure), uEye: new Vector3().setFromMatrixPosition(camera.matrixWorld),
      };
      const shaped = s.moteSquare || s.moteStretch > 0 || s.moteNear > 0;
      if (shaped) Object.assign(values, { uNear: s.moteNear, uSquare: s.moteSquare ? 1 : 0, uStretch: s.moteStretch });
      this.moteMesh.material = this.moteMaterials[shaped ? 1 : 0];
      const u = this.moteMesh.material.uniforms;
      for (const k in values) u[k]!.value = values[k];
      this.moteMesh.geometry.instanceCount = s.moteCount;
      renderer.setRenderTarget(m);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.render(this.moteScene, camera);
      source.tMotes = m.texture;
    }
    const kind = `${dof}${on.motes}`;
    if (on.bloom) {
      const B = T.bloom;
      const inv = (t: WebGLRenderTarget) => new Vector2(1 / t.width, 1 / t.height);
      this.pass(B[0]!, this.material(`bright${kind}`, () => BRIGHT_FRAGMENT(dof, on.motes)), { ...source, uInv: inv(B[0]!), uThreshold: s.bloomThreshold });
      const down = this.material('down', () => DOWN_FRAGMENT);
      for (let i = 1; i < B.length; i++) this.pass(B[i]!, down, { tMap: B[i - 1]!.texture, uInv: inv(B[i]!) });
      const up = this.material('up', () => UP_FRAGMENT, true);
      const gain = 0.35 + 0.65 * s.bloomRadius;
      for (let i = B.length - 2; i >= 0; i--) this.pass(B[i]!, up, { tMap: B[i + 1]!.texture, uInv: inv(B[i]!), uGain: gain });
      let total = 0;
      for (let i = 0; i < B.length; i++) total += gain ** i;
      source.tBloom = B[0]!.texture;
      source.uBloom = s.bloom / total;
    }
    const final = this.material(`final${kind}${on.bloom}`, () => FINAL_FRAGMENT(dof, on.motes, on.bloom));
    this.pass(rt, final, { ...source, uInv: new Vector2(1 / w, 1 / h), uWarmth: s.warmth, uVignette: s.vignette, uSoft: s.soft && !shaded ? 1 : 0, uGrain: sky || beams || (traced && s.sky) ? 1.5 / 255 : 0 });
    this.unbind();
  }

  /**
   * 画场景之前：从镜面里看过去画一遍。draw 用给的镜头画场景。没有反光面、镜头在它底下时返回 false。
   * 倒影的边长是缓冲的一半（超采样 2 倍时正好是输出的大小）
   */
  drawMirror(rt: WebGLRenderTarget, camera: Camera, s: LookState, draw: (camera: Camera) => void, bare: ((camera: Camera) => void) | null = null): boolean {
    const cam = s.reflect ? this.mirror.aim(camera, s.reflectHeight) : null;
    if (!cam) return false;
    const { width: w, height: h } = rt;
    if (this.mirrors?.copy.width !== w || this.mirrors.copy.height !== h) {
      this.freeMirror();
      const pixels = Math.ceil((w * h * 12 + halfOf(w) * halfOf(h) * 12) / 12);
      this.budget.reserve(pixels);
      const copy = new WebGLRenderTarget(w, h, { ...MIRROR_OPTIONS, depthBuffer: false, count: 2 });
      Object.assign(copy.textures[1]!, { type: FloatType, format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter });
      this.mirrors = { map: mirrorMap(halfOf(w), halfOf(h)), copy, bare: null, pixels };
      this.budget.add(pixels);
    }
    const m = this.mirrors;
    const into = (target: WebGLRenderTarget, paint: (camera: Camera) => void) => {
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear(true, true, false);
      paint(cam);
    };
    if (bare) {
      if (!m.bare) {
        const pixels = m.map.width * m.map.height;
        this.budget.reserve(pixels);
        m.bare = mirrorMap(m.map.width, m.map.height);
        m.pixels += pixels;
        this.budget.add(pixels);
      }
      into(m.bare, bare);
    }
    into(m.map, draw);
    return true;
  }

  /** 画完场景、做画面处理之前：把倒影合到地面或水面上，水面的深度也写进去。traced：颜色已经由路径追踪画好，只写深度；
   * 'added'：只在追踪好的颜色上补没有追踪的东西的倒影，不写深度（drawMirror 要给过 bare） */
  applyMirror(rt: WebGLRenderTarget, depth: Texture, camera: Camera, s: LookState, light: LightState | null, traced: boolean | 'added'): void {
    const { map, copy, bare } = this.mirrors!;
    const added = traced === 'added';
    this.pass(copy, this.material('reflectCopy', () => COPY_FRAGMENT), { tColor: rt.texture, tDepth: depth });
    const sun = this.aim(light);
    this.invProj.copy(camera.projectionMatrixInverse);
    const m = this.material(`${added ? 'reflectAdded' : 'reflect'}${s.fogLayered}`, () => REFLECT_FRAGMENT(added, s.fogLayered));
    m.depthTest = true;
    m.depthWrite = !added;
    m.depthFunc = AlwaysDepth;
    m.colorWrite = traced !== true;
    this.pass(rt, m, {
      tColor: copy.textures[0], tDepth: copy.textures[1], uInvProj: this.invProj, uCamWorld: camera.matrixWorld, uOrtho: camera.projectionMatrix.elements[15] === 1 ? 1 : 0, uSize: new Vector2(rt.width, rt.height),
      ...this.air(s, sun), uFog: s.fog,
      tMirror: map.texture, tMirrorDepth: map.depthTexture, ...(added && { tBare: bare!.texture, tBareDepth: bare!.depthTexture }), uToMap: this.mirror.toMap, uFromMap: this.mirror.fromMap,
      uViewProj: new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      uMirror: new Vector4(s.reflectHeight, s.reflectAmount, s.reflectRoughness, s.reflect === 'water' ? 1 : 0),
      uRipple: new Vector4(s.reflectRipple, rippleTile(s), s.reflectClarity, 2 / (camera.projectionMatrix.elements[5]! * rt.height)),
      uPhase: ripplePhases(s), uWater: waterLight(light, new Vector3()).multiply(s.reflectColor),
      uAround: light?.on ? light.ambient : new Vector3(1, 1, 1), uHasSky: s.sky ? 1 : 0, uSunLight: sun >= 0 ? light!.dirColor[sun]! : new Vector3(),
    });
    this.unbind();
  }

  /** 描边和倒角之前：draw 把世界里的东西画成面法线和材质编号 */
  drawFaces(rt: WebGLRenderTarget, draw: () => void): void {
    const { width: w, height: h } = rt;
    if (this.lineTarget?.rt.width !== w || this.lineTarget.rt.height !== h) {
      this.freeLines();
      this.budget.reserve(w * h);
      const map = new WebGLRenderTarget(w, h, { type: HalfFloatType, format: RGBAFormat, stencilBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
      map.depthTexture = new DepthTexture(w, h, UnsignedIntType);
      map.depthTexture.minFilter = map.depthTexture.magFilter = NearestFilter;
      this.lineTarget = { rt: map, pixels: w * h };
      this.budget.add(w * h);
    }
    const ids = this.lineTarget!.rt;
    this.renderer.setRenderTarget(ids);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    draw();
  }

  /**
   * 画完场景的颜色和深度、drawFaces 之后，做别的画面处理之前：棱上的倒角亮边。lights 是 LightRig.values()。
   * traced：同 drawLines
   */
  drawBevel(rt: WebGLRenderTarget, camera: Camera, s: LookState, unit: number, traced: boolean, lights: Record<string, unknown>): void {
    const { width: w, height: h } = rt;
    if (this.bevelTarget?.rt.width !== w || this.bevelTarget.rt.height !== h) {
      this.freeBevel();
      const pixels = Math.ceil((w * h * 8) / 12);
      this.budget.reserve(pixels);
      this.bevelTarget = { rt: new WebGLRenderTarget(w, h, { ...MIRROR_OPTIONS, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false }), pixels };
      this.budget.add(pixels);
    }
    const copy = this.bevelTarget!.rt;
    const ids = this.lineTarget!.rt;
    this.pass(copy, this.material('bevelCopy', () => PLAIN_COPY_FRAGMENT), { tColor: rt.texture });
    this.invProj.copy(camera.projectionMatrixInverse);
    const m = this.material('bevel', () => BEVEL_FRAGMENT(HEAD, VIEW, COC), true);
    this.pass(rt, m, {
      ...lights,
      tColor: copy.texture, tLine: ids.texture, tDepth: ids.depthTexture, uInvProj: this.invProj, uCamWorld: camera.matrixWorld, uOrtho: camera.projectionMatrix.elements[15] === 1 ? 1 : 0, uSize: new Vector2(w, h),
      uScale: (camera.projectionMatrix.elements[5]! * h) / 2,
      uBevel: new Vector2(s.bevelWidth, s.bevel),
      uLineWater: new Vector3(s.reflectHeight, s.reflectClarity, traced && s.reflect === 'water' ? 1 : 0),
      uFocus: s.focus, uAperture: (s.aperture * unit) / 2, uBlurred: traced && s.blurs ? 1 : 0,
    });
    dropShadows(m);
    this.unbind();
  }

  /**
   * drawFaces 之后：描边。traced：rt 里的颜色是路径追踪画的，已经有虚化和水面
   */
  drawLines(rt: WebGLRenderTarget, camera: Camera, s: LookState, unit: number, traced: boolean): void {
    const { width: w, height: h } = rt;
    const ids = this.lineTarget!.rt;
    this.invProj.copy(camera.projectionMatrixInverse);
    const m = this.material('lines', () => LINES_FRAGMENT(HEAD, VIEW, COC));
    // 只盖颜色，不动原来的 alpha
    Object.assign(m, { transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
    this.pass(rt, m, {
      tLine: ids.texture, tDepth: ids.depthTexture, uInvProj: this.invProj, uCamWorld: camera.matrixWorld, uOrtho: camera.projectionMatrix.elements[15] === 1 ? 1 : 0, uSize: new Vector2(w, h),
      uScale: (camera.projectionMatrix.elements[5]! * h) / 2,
      uLine: new Vector4(s.lineWidth * unit, s.lines, Math.cos((s.lineAngle * Math.PI) / 180), s.lineFade),
      uLineOn: s.lineOn, uLineColor: s.lineColor,
      uLineWater: new Vector3(s.reflectHeight, s.reflectClarity, traced && s.reflect === 'water' ? 1 : 0),
      uFocus: s.focus, uAperture: (s.aperture * unit) / 2, uBlurred: traced && s.blurs ? 1 : 0,
    });
    this.unbind();
  }

  private freeLines(): void {
    if (!this.lineTarget) return;
    this.lineTarget.rt.depthTexture?.dispose();
    this.lineTarget.rt.dispose();
    this.budget.add(-this.lineTarget.pixels);
    this.lineTarget = null;
  }

  private freeBevel(): void {
    if (!this.bevelTarget) return;
    this.bevelTarget.rt.dispose();
    this.budget.add(-this.bevelTarget.pixels);
    this.bevelTarget = null;
  }

  private freeMirror(): void {
    if (!this.mirrors) return;
    this.mirrors.map.depthTexture?.dispose();
    this.mirrors.map.dispose();
    this.mirrors.copy.dispose();
    this.mirrors.bare?.depthTexture?.dispose();
    this.mirrors.bare?.dispose();
    this.budget.add(-this.mirrors.pixels);
    this.mirrors = null;
  }

  /** 天空里的太阳：投影子的平行光，没有时是第一盏；返回第几盏，−1 是没有 */
  private aim(light: LightState | null): number {
    const sun = light?.on ? (light.shadowIndex >= 0 ? light.shadowIndex : light.dirCount > 0 ? 0 : -1) : -1;
    if (sun < 0) return sun;
    this.sunDir.copy(light!.dir[sun]!);
    // 天空里太阳的颜色跟着灯，亮度封顶 1：灯的强度是照在方块上的，天空另有自己的亮度
    this.sunColor.copy(light!.dirColor[sun]!);
    const peak = Math.max(this.sunColor.x, this.sunColor.y, this.sunColor.z);
    if (peak > 1) this.sunColor.multiplyScalar(1 / peak);
    return sun;
  }

  /** 天空和雾的颜色、形状 */
  private air(s: LookState, sun: number): Record<string, unknown> {
    return {
      uTop: s.top,
      uHorizon: s.horizon,
      uGround: s.ground,
      uSunDir: this.sunDir,
      uSunColor: this.sunColor,
      uSun: new Vector4((s.sunSize * Math.PI) / 180, s.sunGlow, s.fogScatter, sun >= 0 ? 1 : 0),
      uGlow: new Vector4(s.glowColor.x, s.glowColor.y, s.glowColor.z, s.glow ? Math.min(1, s.sunGlow) : 0),
      uGlowShape: new Vector2(2 ** (5 - 5 * s.glowSize), s.curve),
      uCloud: new Vector4(s.clouds, s.cloudBlocky ? 1 : 0, s.cloudShift.x, s.cloudShift.y),
      uCloudColor: s.cloudColor,
      uFogAuto: s.fogAuto ? 1 : 0,
      uFogColor: s.fogColor,
      uFogShape: new Vector4(s.fogNear, s.fogFar, s.fogHeight, s.fogBase),
      ...(s.fogLayered ? { uFogStops: s.fogStops, uFogSteps: s.fogSteps } : {}),
    };
  }

  /**
   * 高质量渲染用：只画天空，读回线性的颜色（预乘 alpha，没乘曝光，第一行是底部）。
   * around：四面八方，等距柱状，没有太阳盘和雾；否则是 camera 看到的那一片
   */
  readSky(camera: Camera, s: LookState, light: LightState | null, width: number, height: number, around: boolean): Float32Array {
    const { renderer } = this;
    const sun = this.aim(light);
    this.invProj.copy(camera.projectionMatrixInverse);
    const rt = new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
    const kind = around ? 'around' : 'view';
    try {
      this.pass(rt, this.material(`sky-${kind}${s.fogLayered}`, () => AIR(false, false, false, kind, false, s.fogLayered)), {
        uInvProj: this.invProj, uCamWorld: camera.matrixWorld, uOrtho: 0, uSize: new Vector2(width, height), uExposure: 1, uSky: around ? 1 : s.skyOpacity,
        ...this.air(s, sun), uFog: around ? 0 : s.fog,
      });
      const raw = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, width, height, raw);
      return Float32Array.from(raw, DataUtils.fromHalfFloat);
    } finally {
      rt.dispose();
      this.unbind();
    }
  }

  /** 太阳不投影子时占位的空阴影贴图 */
  private noShadow(): Texture {
    if (!this.blank) {
      this.blank = createShadowTarget(1, 1);
      // 从没画过的目标在显卡上还没有贴图，绑上去整次绘制会失败，画面全黑
      this.renderer.initRenderTarget(this.blank);
    }
    return this.blank.depthTexture!;
  }

  /** 不留贴图引用：模板代码拿不到任何合成缓冲 */
  private unbind(): void {
    for (const m of [...this.materials.values(), ...this.moteMaterials]) for (const k in m.uniforms) if (k.startsWith('t')) m.uniforms[k]!.value = null;
  }

  free(): void {
    this.freeLines();
    this.freeBevel();
    this.freeMirror();
    this.freeTargets();
  }

  private freeTargets(): void {
    const T = this.targets;
    if (!T) return;
    for (const rt of [T.air, T.half, T.blur, T.motes, ...(T.ao ?? []), ...(T.shafts ?? []), ...T.bloom]) rt?.dispose();
    this.budget.add(-T.pixels);
    this.targets = null;
  }

  dispose(): void {
    this.free();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.blank?.dispose();
    this.blank = null;
    this.mesh.geometry.dispose();
    this.moteMesh.geometry.dispose();
    for (const m of this.moteMaterials) m.dispose();
  }
}
