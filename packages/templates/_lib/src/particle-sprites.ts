// 带贴图的闭式粒子（第 5 批，docs/templates/batch-5.md）：原版的粒子贴图（particle/*）大多是一组单张的小图
// （generic_0…7、big_smoke_0…11、sonic_boom_0…15），粒子按年龄换图，或者出生时挑一张（附魔的 sga_a…z）。
// 引擎给的是一张张独立的贴图、模板读不到像素，拼不成图集，所以这里每一张图一个批次（shader-particles 的 particleBatch，
// 一次绘制）：顶点着色器按模板给的闭式算出粒子此刻的位置、大小、帧号，帧号不是这个批次的图时把粒子收成一个点。
// 一组图有 k 张就是 k 次绘制，每次过一遍全部粒子的顶点（k × 4 × 粒子数个顶点，几千个粒子也只是几万个顶点）。
//
// 模板只写 GLSL 的运动函数（硬性规则 2：只读 uniform 和 setup 里算好的顶点属性）：
//
//   bool particle(out Particle p)   // 活着返回 true，并填好 p
//
// Particle 的字段：pos（舞台坐标，设计单位）、size（边长，设计单位）、alpha（0–1）、frame（第几张图，取整）、
// tint（乘在贴图上的线性颜色，游戏里粒子就是灰度贴图乘颜色）、rot（弧度）。uTime 自动带上，update(t) 里用 setTime 设。
//
// 缺贴图时（没有原版素材、资源包删了某一张）：那一张的批次改画纯色的形状（fallback，默认是方块），不画占位图，不记警告。
import type { SetupContext } from '@allay/template-sdk';
import type { Uniform, Uniforms } from './shader-kit';
import { optionalTexture } from './shader-kit';
import { particleBatch, type ParticleAttribute, type ParticleBatch } from './shader-particles';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;

/** 一组粒子图：按帧号排好；某一张没有时是 null */
export type SpriteFrames = readonly (Texture | null)[];

/**
 * 按 ID 取一组可选的粒子图。每一项可以是一个 ID，也可以是按“新路径 → 旧路径”排的几个 ID（取第一个有的）。
 * 全部是可选贴图：没有时是 null，不记警告。
 */
export async function spriteFrames(ctx: SetupContext, ids: readonly (string | readonly string[])[]): Promise<(Texture | null)[]> {
  return Promise.all(ids.map((id) => optionalTexture(ctx, typeof id === 'string' ? [id] : id)));
}

/** `minecraft:particle/<前缀><i>` 的一串 ID，i 从 0 到 count − 1（generic_0…7 这样的） */
export function numberedIds(prefix: string, count: number): string[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => `minecraft:particle/${prefix}${i}`);
}

/** 粒子着色器里公用的声明：Particle 结构、旋转。模板的 motion 写在它后面 */
export const GLSL_PARTICLE_HEAD = /* glsl */ `
struct Particle {
  vec2 pos;
  float size;
  float alpha;
  float frame;
  vec3 tint;
  float rot;
};
uniform float uTime;
/** 把 p 填成默认值：原点、大小 0、不透明、第 0 张图、白色、不转 */
void particleInit(out Particle p) {
  p.pos = vec2(0.0);
  p.size = 0.0;
  p.alpha = 1.0;
  p.frame = 0.0;
  p.tint = vec3(1.0);
  p.rot = 0.0;
}
`;

const VERTEX_MAIN = /* glsl */ `
attribute vec2 aCorner;
uniform float uFrame;
uniform float uSnap;
varying vec2 vUv;
varying vec3 vTint;
varying float vAlpha;
varying float vFrame;
void main() {
  Particle p;
  particleInit(p);
  bool alive = particle(p);
  float f = floor(p.frame + 0.5);
  // 死了、看不见、或者此刻的帧号不是这个批次的图：收成画面外的一个点
  if (!alive || p.alpha <= 0.0 || p.size <= 0.0 || (uFrame >= 0.0 && f != uFrame)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vUv = aCorner + 0.5;
  vTint = p.tint;
  vAlpha = min(1.0, p.alpha);
  vFrame = f;
  float c = cos(p.rot);
  float s = sin(p.rot);
  vec2 q = mat2(c, s, -s, c) * (aCorner * p.size);
  vec2 pos = p.pos;
  // 像素画的粒子：中心吸附到 uSnap 的格子上（0 时不吸附），免得一颗 8 像素的粒子在两格之间发虚
  if (uSnap > 0.0) pos = (floor(pos / uSnap) + 0.5) * uSnap;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos + q, 0.0, 1.0);
}
`;

const FRAGMENT_TEXTURE = /* glsl */ `
uniform sampler2D uTex;
uniform float uLumAlpha;
varying vec2 vUv;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec4 c = texture2D(uTex, vUv);
  // 游戏里按加法混合画的粒子（gust_* 有几帧是整块不透明的深色底）：亮度当覆盖率，颜色取归一化后的亮色
  if (uLumAlpha > 0.5) {
    float m = max(c.r, max(c.g, c.b));
    c = m > 1e-4 ? vec4(c.rgb / m, c.a * m) : vec4(0.0);
  }
  float a = c.a * vAlpha;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(c.rgb * vTint, a);
}
`;

/** 缺贴图时的形状：uv 是粒子里的 0–1 坐标，frame 是帧号；返回覆盖率 0–1 */
export const FALLBACK_SQUARE = /* glsl */ `float fallbackShape(vec2 uv, float frame) { return 1.0; }`;
/** 缺贴图时的形状：实心的圆 */
export const FALLBACK_DISC = /* glsl */ `float fallbackShape(vec2 uv, float frame) { return step(length(uv - 0.5), 0.5); }`;

const fragmentFallback = (shape: string) => /* glsl */ `
${shape}
varying vec2 vUv;
varying vec3 vTint;
varying float vAlpha;
varying float vFrame;
void main() {
  float a = fallbackShape(vUv, vFrame) * vAlpha;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vTint, a);
}
`;

export interface SpriteParticlesOptions {
  count: number;
  /** 每个粒子的顶点属性（名字 → 数据），motion 里按名字读；aCorner 自动带上 */
  attributes: Record<string, ParticleAttribute>;
  /** GLSL：attribute、uniform 的声明和 `bool particle(out Particle p)`，接在 GLSL_PARTICLE_HEAD 后面 */
  motion: string;
  /** 帧号 → 贴图。空数组或全部缺失时只建一个纯色的批次（帧号不限） */
  frames: SpriteFrames;
  /** 缺贴图时的形状（GLSL，`float fallbackShape(vec2 uv, float frame)`），默认方块 */
  fallback?: string;
  /** 模板自己的 uniform（uTime、uFrame、uSnap、uTex 由这里加） */
  uniforms?: Uniforms;
  /**
   * 贴图在游戏里是加法混合的（只加亮）：导出是直通 alpha，表达不了（docs/template-catalog.md 3.3），
   * 这里把贴图的亮度当覆盖率普通混合，暗底上看起来和发光差不多
   */
  luminanceAlpha?: boolean;
  /** 位置吸附的格子（设计单位），0 不吸附 */
  snap?: number;
  renderOrder?: number;
}

export interface SpriteParticles {
  /** 每张图一个批次（全缺时一个） */
  batches: readonly ParticleBatch[];
  /** 各批次共用的时间 uniform */
  time: Uniform<number>;
  /** 有几张图拿到了（0 表示全部走纯色的退回画法） */
  textured: number;
  setTime(t: number): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

/** 声音的位置：舞台坐标 → 方块（画面半宽 = 8 格、在听者前方 6 格，和 block-wipe 等的约定相同） */
export function cuePosition(stage: { width: number }, x: number, y: number): { x: number; y: number; z: number } {
  const toBlocks = 8 / (stage.width / 2);
  return { x: x * toBlocks, y: y * toBlocks, z: -6 };
}

/** 建一组带贴图的闭式粒子：见文件开头 */
export function spriteParticles(ctx: SetupContext, opts: SpriteParticlesOptions): SpriteParticles {
  const time = { value: 0 };
  const snap = { value: Math.max(0, opts.snap ?? 0) };
  const vertex = `${GLSL_PARTICLE_HEAD}\n${opts.motion}\n${VERTEX_MAIN}`;
  const fallback = fragmentFallback(opts.fallback ?? FALLBACK_SQUARE);
  const textured = opts.frames.filter((f) => f !== null).length;
  const make = (frame: number, tex: Texture | null): ParticleBatch =>
    particleBatch(ctx, {
      count: opts.count,
      attributes: opts.attributes,
      vertex,
      fragment: tex ? FRAGMENT_TEXTURE : fallback,
      uniforms: { ...opts.uniforms, uTime: time, uFrame: { value: frame }, uSnap: snap, ...(tex ? { uTex: { value: tex }, uLumAlpha: { value: opts.luminanceAlpha ? 1 : 0 } } : {}) },
      renderOrder: opts.renderOrder ?? 0,
    });
  const batches = textured === 0 ? [make(-1, null)] : opts.frames.map((tex, i) => make(i, tex));
  return {
    batches,
    time,
    textured,
    setTime(t: number) {
      time.value = t;
    },
    setVisible(visible: boolean) {
      for (const b of batches) b.mesh.visible = visible;
    },
    dispose() {
      for (const b of batches) b.dispose();
    },
  };
}

/** 游戏里“寿命内从最后一张走到第一张”这类按年龄换图的帧号（particles/*.json 的 textures 顺序就是播放顺序）：age 是 0–1 */
export function ageFrame(age: number, frames: number): number {
  if (frames <= 1) return 0;
  return Math.min(frames - 1, Math.max(0, Math.floor(age * frames)));
}

/** GLSL 版的 ageFrame：模板的 motion 里用 */
export const GLSL_AGE_FRAME = /* glsl */ `
float ageFrame(float age, float frames) {
  return frames <= 1.0 ? 0.0 : clamp(floor(age * frames), 0.0, frames - 1.0);
}
`;
