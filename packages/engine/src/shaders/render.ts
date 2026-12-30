import * as THREE from 'three';
import type { ShaderScene } from '@allay/template-sdk';
import { Device, isImage, isNative, numbers, same, type GL, type Image, type Linked, type NativeGL, type Values } from './device';
import { Computes } from './storage';
import { TARGETS, type TextureSources } from './textures';
import { CAMERA_POSITION_UNIFORM, FOG_UNIFORMS } from './glsl';
import { RENDER_STAGES } from './preprocess';
import { Geometry, mappedId } from './geometry';
import { resolveLayer, resolveShadow, type Pack, type Program } from './programs';
import { packView, SHADOW_PLANES, skyAt, type PackView } from './frame';
import type { Draw } from './scene';
import { Sky, type SkyPart } from './sky';
import { surfaceOf } from '../lighting';
import { colorIndex, flips, outputs, targetNames, Targets } from './targets';
import type { ExpressionEnv } from './expression';

const base: Program = {
  name: 'builtin', targets: [0], constants: {}, fullscreen: false,
  vertex: `precision highp float;
    in vec3 position; in vec2 uv; in vec4 amColor;
    uniform mat4 projectionMatrix, modelViewMatrix; uniform mat3 amMapMatrix;
    uniform vec3 amLightPosition; uniform float amLightLevel, amWarp;
    #ifdef AM_INSTANCED
    in mat4 instanceMatrix; in vec3 amInstanceColor; in float amInstanceOpacity;
    #endif
    out vec2 vUv; out vec4 tint; out float blockLight;
    void main(){vec4 p=vec4(position,1.); tint=amColor;
    #ifdef AM_INSTANCED
      p=instanceMatrix*p; tint*=vec4(amInstanceColor,amInstanceOpacity);
    #endif
      p=modelViewMatrix*p; blockLight=max(0.,amLightLevel-distance(p.xyz,amLightPosition))/15.;
      if(amWarp>0.)p.xy*=-p.z*amWarp;
      gl_Position=projectionMatrix*p; vUv=(amMapMatrix*vec3(uv,1.)).xy;}`,
  fragment: `precision highp float;
    in vec2 vUv; in vec4 tint; in float blockLight;
    uniform sampler2D gtexture; uniform float alphaTestRef;
    uniform vec3 amLightColor;
    out vec4 outColor;
    void main(){vec4 c=texture(gtexture,vUv)*tint; if(c.a<=alphaTestRef)discard;
      c.rgb+=c.rgb*amLightColor*blockLight; outColor=c;}`,
};
// 常规混合写到透明黑上，得到的是包的颜色空间里的预乘值。必须先除掉混合产生的 alpha，再做后处理或 sRGB 解码。
// 包的 alpha 可能另有用途，只在原几何确实半透明时校正，最终覆盖率始终取 Three 的原材质。
const foreground = `vec3 straight(vec4 c,float a){return a>0. && a<1. && c.a>0. && c.a<1. ? c.rgb/c.a : c.rgb;}`;
/*
 * 透明输出时，泛光、光晕会越出物体的轮廓。包把它们和自己的天空加在一起，单看一张图分不开，所以用同一份历史再画一遍没有物体的画面（empty），
 * 多出来的部分就是光。预览和剪辑软件都按 sRGB 数值叠加，所以 alpha 取光的 sRGB 值里最亮的通道，颜色除以它：叠在黑底上正好是原来的光，叠在别的底上近似加亮。
 * 有的包带颗粒，两遍之间的微小差别不算光（GLOW_FLOOR）。lit 是和 empty 同一个样本的有物体的画面（线性值）：平均过的画面噪点不一样，相减会剩下噪点。
 */
const GLOW_FLOOR = 0.004;
const toLinear = `vec3 toLinear(vec3 c){c=clamp(c,0.,1.); return mix(pow((c+0.055)/1.055,vec3(2.4)),c/12.92,lessThanEqual(c,vec3(0.04045)));}`;
const toSrgb = `vec3 toSrgb(vec3 l){return mix(1.055*pow(l,vec3(1./2.4))-0.055,l*12.92,lessThanEqual(l,vec3(0.0031308)));}`;
const glowOf = `vec3 glowOf(vec2 uv){vec3 d=max(texture(lit,uv).rgb-toLinear(texture(empty,uv).rgb),0.); float m=max(d.r,max(d.g,d.b)); return m>0.?d*(max(m-${GLOW_FLOOR},0.)/m):d;}`;
const overBlack = `vec4 overBlack(vec3 light){vec3 s=toSrgb(light); float a=max(s.r,max(s.g,s.b)); return a>0.?vec4(toLinear(s/a)*a,a):vec4(0.);}`;
// 只写颜色，Three 的深度原样留给之后的叠层。
export const resolve: Program = {
  name: 'resolve', targets: [], constants: {}, fullscreen: true,
  vertex: `in vec3 position; void main(){gl_Position=vec4(position.xy*2.-1.,0.,1.);}`,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result, lit, empty; uniform bool blended, opaque, linear; uniform int glow; out vec4 outColor;
    ${foreground} ${toLinear} ${toSrgb} ${glowOf} ${overBlack}
    void main(){ivec2 p=ivec2(gl_FragCoord.xy); float a=opaque?1.:clamp(texelFetch(coverage,p,0).a,0.,1.);
      vec2 uv=gl_FragCoord.xy/vec2(textureSize(coverage,0)); vec4 c=texture(result,uv); if(linear)c.rgb=toSrgb(c.rgb);
      if(a>0.)outColor=vec4(toLinear(blended?straight(c,a):c.rgb)*a,a);
      else{vec3 light=glow==1?glowOf(uv):glow==2&&c.a<0.5?toLinear(c.rgb):vec3(0.);
        outColor=overBlack(light);}}`,
};
/** 独立进程用：把结果还原成直通颜色交回去，覆盖率和转线性留给引擎那边。没有物体的地方交回光，alpha 写 0（resolve 的 glow 2） */
const encode: Program = {
  name: 'encode', targets: [], constants: {}, fullscreen: true, vertex: resolve.vertex,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result, lit, empty; uniform bool blended, linear; uniform int glow; out vec4 outColor;
    ${foreground} ${toLinear} ${toSrgb} ${glowOf}
    void main(){vec2 uv=gl_FragCoord.xy/vec2(textureSize(coverage,0)); vec4 c=texture(result,uv); if(linear)c.rgb=toSrgb(c.rgb);
      float a=texelFetch(coverage,ivec2(gl_FragCoord.xy),0).a;
      if(glow==1&&a<=0.)outColor=vec4(toSrgb(glowOf(uv)),0.);
      else outColor=vec4(clamp(blended?straight(c,a):c.rgb,0.,1.),1.);}`,
};
/** 把一遍的成品换成线性值，按权重加进平均值。噪点要在线性空间里平均，否则偏暗 */
const average: Program = {
  name: 'average', targets: [], constants: {}, fullscreen: true, vertex: resolve.vertex,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result; uniform float weight; out vec4 outColor;
    ${toLinear}
    void main(){vec4 c=texture(result,gl_FragCoord.xy/vec2(textureSize(coverage,0)));
      outColor=vec4(toLinear(c.rgb),clamp(c.a,0.,1.))*weight;}`,
};
const unpremultiply: Program = {
  name: 'foreground', targets: [], constants: {}, fullscreen: true, vertex: resolve.vertex,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result; out vec4 outColor;
    ${foreground}
    void main(){ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(result,p,0);
      outColor=vec4(straight(c,texelFetch(coverage,p,0).a),c.a);}`,
};
// 在远平面画一个全屏三角形，深度测试 LEQUAL 只通过深度仍为清除值 1 的像素，即没有任何几何的地方。
// 不采样也不写深度，不与正在写的 colortex0 形成反馈环。
const voidMask: Program = {
  name: 'void', targets: [], constants: {}, fullscreen: true,
  vertex: `in vec3 position; void main(){gl_Position=vec4(position.xy*2.-1.,1.,1.);}`,
  fragment: `precision highp float; out vec4 outColor; void main(){outColor=vec4(0.);}`,
};

function factorsOf(gl: GL, spec: string | undefined) {
  const factors: Record<string, number> = {
    ZERO: gl.ZERO, ONE: gl.ONE, SRC_ALPHA: gl.SRC_ALPHA, ONE_MINUS_SRC_ALPHA: gl.ONE_MINUS_SRC_ALPHA,
    SRC_COLOR: gl.SRC_COLOR, ONE_MINUS_SRC_COLOR: gl.ONE_MINUS_SRC_COLOR, DST_COLOR: gl.DST_COLOR, ONE_MINUS_DST_COLOR: gl.ONE_MINUS_DST_COLOR,
    DST_ALPHA: gl.DST_ALPHA, ONE_MINUS_DST_ALPHA: gl.ONE_MINUS_DST_ALPHA
  };
  const [s, d, sa, da] = (spec ?? 'SRC_ALPHA ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA').split(/\s+/).map((name) => factors[name]);
  if (s === undefined || d === undefined) throw new Error(`Unsupported blend ${spec}`);
  // 常规直通混合的 alpha 只乘一次，供后续恢复前景色。显式指定的其他混合方式保留包的语义。
  const standard = s === gl.SRC_ALPHA && d === gl.ONE_MINUS_SRC_ALPHA;
  return { args: [s, d, sa ?? (standard ? gl.ONE : s), da ?? d] as const, standard: standard && (sa === undefined || sa === gl.ONE) && (da === undefined || da === gl.ONE_MINUS_SRC_ALPHA) };
}
/** 返回第 0 个附件是不是按常规直通方式混合。specs 是逐附件的设置，下标同 drawBuffers。 */
function blend(dev: Device, spec: string | undefined, transparent: boolean, specs: readonly (string | undefined)[] = []) {
  const { gl } = dev;
  const on = spec !== 'off' && (!!spec || transparent);
  let standard = false;
  if (on) {
    const f = factorsOf(gl, spec);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(...f.args);
    standard = f.standard;
  } else gl.disable(gl.BLEND);
  if (!specs.some(Boolean)) return standard;
  const ext = dev.perTarget;
  specs.forEach((own, i) => {
    if (!own) return;
    // 没有扩展时，包里写了逐缓冲混合的在装载时就已拒绝；剩下的是引擎给淡出加的 off，附件会跟着颜色一起混合
    if (own === 'off') ext?.disableiOES(gl.BLEND, i);
    else if (ext) {
      const f = factorsOf(gl, own);
      ext.enableiOES(gl.BLEND, i);
      ext.blendFuncSeparateiOES(i, ...f.args);
      if (!i) standard = f.standard;
    }
    if (!i && own === 'off') standard = false;
  });
  return standard;
}
/** 这一组几何要不要混合。实例化的方块为了逐个淡出一律标成半透明；实际全不透明时按不透明画，包写在附件 alpha 里的材质数据才不会被混合掉。 */
function translucent({ mesh, info }: Draw, material: THREE.Material) {
  if (!material.transparent) return false;
  const render: unknown = material.userData.render;
  if (!render || render === 'translucent' || material.opacity < 1) return true;
  const instance = mesh.geometry.getAttribute('instanceOpacity');
  if (instance) for (let i = 0; i < instance.count; i++) if (instance.getX(i) < 1) return true;
  const data = info.transform?.();
  if (data) for (let i = 7; i < data.length; i += 8) if (data[i]! > 0 && data[i]! < 1) return true;
  return false;
}
/** 加载器给几何程序加的默认透明裁剪（Iris 的 ONE_TENTH）。包多半不自己丢弃透明像素。不透明的方块和半透明层不裁。 */
function cutoff(info: Draw['info'], material: THREE.Material) {
  if (info.layer === 'water') return -1;
  return material.alphaTest > 0 || material instanceof THREE.ShaderMaterial || material.userData.render === 'cutout' ? 0.1 : -1;
}
/** 玩家和生物用自己的着色器材质，贴图放在 uniform 里 */
export function mapOf(material: THREE.Material): THREE.Texture | null {
  if (material instanceof THREE.ShaderMaterial) {
    const value: unknown = material.uniforms.map?.value;
    return value instanceof THREE.Texture ? value : null;
  }
  return 'map' in material && material.map instanceof THREE.Texture ? material.map : null;
}
export function uvMatrix(material: THREE.Material) {
  if (!(material instanceof THREE.ShaderMaterial)) return mapOf(material)?.matrix ?? identityUv;
  const offset: unknown = material.uniforms.uvOffset?.value;
  return offset instanceof THREE.Vector2 ? new THREE.Matrix3().makeTranslation(offset.x, offset.y) : identityUv;
}
/** 包里写 -1 表示用渲染距离 */
const plane = (value: string | undefined, fallback: number, distance: number) => value === undefined ? fallback : Number(value) === -1 ? distance : Number(value) || 0;
/** 受伤的红色叠加 */
export function overlayOf(material: THREE.Material) {
  const value: unknown = material instanceof THREE.ShaderMaterial ? material.uniforms.overlay?.value : undefined;
  return value instanceof THREE.Vector4 ? value.toArray() : [0, 0, 0, 0];
}
/** 渲染到哪里、画完怎么还原状态。Three 的渲染器满足这个接口；独立进程里没有 Three 的渲染器 */
export type Surface = Pick<THREE.WebGLRenderer, 'getContext' | 'resetState' | 'setRenderTarget'>;
const materialsOf = (mesh: THREE.Mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
/** 时间从装载游戏一分钟后算起：有的包在头几秒显示标题画面或淡入，曝光也从头适应。 */
const CLOCK = 60;
/**
 * 有历史缓冲的包每个输出帧先画几遍再出图。装载时试画小图，取和最多那档看不出差别的最少一档（world.ts 的 rehearse）；
 * 要用独立进程的包多半把云、反射分摊到十几帧里累积，一律用最多的。
 */
export const WARMUPS = [2, 4, 8, 16] as const;
/**
 * 第一遍预热之后每遍的 frameTime（秒）。有的包按 frameTime × 系数线性趋近目标，步子太大会冲过头、来回震荡；
 * 第一遍历史是空的，仍用大步长，按指数趋近的包一遍就到位。
 */
const SETTLE = 0.5;
/** 预热时自动曝光每遍至少走这么多（programs.ts 的 adaptFast） */
const ADAPT = 0.5;
/** 体素光照每遍只传播一格，走完 15 级至少要这么多遍。预热不够时先单独推进光照 */
const SPREAD = 14;
const stage = {
  basic: 'NONE', textured: 'PARTICLES', skybasic: 'SKY', skytextured: 'CUSTOM_SKY', terrain: 'TERRAIN_SOLID',
  entities: 'ENTITIES', block: 'BLOCK_ENTITIES', hand: 'HAND_SOLID', water: 'TERRAIN_TRANSLUCENT', overlay: 'NONE',
} as const;
const identity = new THREE.Matrix4();
const identityUv = new THREE.Matrix3();
const ortho = new THREE.Matrix4().makeOrthographic(0, 1, 1, 0, -1, 1);

const NONE: ReadonlySet<number> = new Set();

/** light：只推进光照；empty：不画物体 */
type PassKind = 'light' | 'empty';
export interface Sampling {
  /** 同一时刻画几遍取平均 */
  samples?: number;
  /** 第一个样本的序号，同一输出帧里接着数 */
  sample?: number;
  /** 这一输出帧后面还要接着用历史 */
  more?: boolean;
  /** 留下越过物体轮廓的光。画了天空时没有意义 */
  glow?: boolean;
}

/**
 * 已链接的程序活到 dispose。渲染目标和包内纹理在 suspend() 时释放、下次 render() 用构造时的 images 重建，
 * 调用方在本对象存活期间不能关闭这些 ImageBitmap。模板几何的缓冲和材质贴图在 resetScene() 时释放。
 */
export class ShaderRenderer {
  private get native(): NativeGL | undefined { return isNative(this.gl) ? this.gl : undefined; }
  private readonly pending = new Map<Program, () => Linked>();
  private readonly linked = { get: (program: Program) => this.pending.get(program)!() };
  private readonly instanced = new Map<Program, Linked>();
  private readonly geometry: Geometry;
  private readonly dev: Device;
  private targets?: Targets;
  private readonly gl: GL;
  private values: Values = {};
  private frame!: PackView;
  private readonly flipped = new Map<Program, ReadonlySet<number>>();
  private shadowView = new THREE.Matrix4();
  /** 不含镜头位置的阴影相机 */
  private shadowRotation = new THREE.Matrix4();
  private blended = false;
  /** 这一遍的成品 */
  private shown!: Image;
  /** 同一时刻的第几个样本：帧号往后推，抖动和噪点换一组 */
  private sample = 0;
  /** 这一帧的覆盖率已经画过 */
  private covered = false;
  /** 上一遍阴影用过的程序和输入，见 shadowInputs() */
  private readonly casters = new Map<Linked, Program>();
  private cast?: Map<string, number[]>;
  private sky?: Sky;
  private opaque = false;
  private computes?: Computes;
  /** 出图前先画几遍。高质量导出时调大，让累积类效果收敛 */
  warmup: number;
  constructor(private readonly renderer: Surface, private readonly pack: Pack, public width: number, public height: number, private readonly images: TextureSources) {
    this.gl = renderer.getContext() as GL;
    this.warmup = this.native ? WARMUPS[3] : WARMUPS[0];
    // 上一个包装载失败或被换掉时，它的程序可能还在后台编译，这时删除会留下一个错误码。不算这个包的错
    while (!this.gl.isContextLost() && this.gl.getError() !== this.gl.NO_ERROR);
    this.dev = new Device(this.gl);
    try {
      // 逐缓冲混合靠扩展。没有时照画会把辅助缓冲混坏，不如明说
      const perBuffer = Object.keys(pack.config.properties).find((key) => /^blend\.[^.]+\.[^.]+$/.test(key) && pack.programs.has(key.split('.')[1]!));
      if (perBuffer && !this.dev.perTarget) throw new Error(`${perBuffer} needs OES_draw_buffers_indexed`);
      this.geometry = new Geometry(this.dev, pack.config.ids);
      const all = [base, unpremultiply, voidMask, average, this.native ? encode : resolve, ...[...pack.programs.values()].filter((p) => !p.computeOnly)];
      if (this.native) this.computes = new Computes(this.dev, this.native, pack.programs.values());
      for (const program of all) this.pending.set(program, this.dev.start(program));
      // 全屏和阴影程序每帧都用，在装载时就报错；几何程序等画到那一层再检查，场景里没有的层出错不影响整个包。
      for (const program of all) if (!program.name.startsWith('gbuffers_')) this.linked.get(program);
      this.allocate();
    } catch (error) { this.dispose(); throw error; }
    finally { renderer.resetState(); }
  }
  /** 读回这一帧（独立进程用）。每像素 4 字节：红、绿、蓝各 10 位 */
  read(out: Uint8Array) {
    const { gl } = this;
    this.dev.target([this.live.encoded!]);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, out);
    this.check('read');
  }
  dispose() { this.dev.dispose(); this.targets = undefined; }
  /** 换场景：释放旧几何的顶点缓冲和材质贴图，保留程序和渲染目标。 */
  resetScene() {
    this.values = {};
    this.geometry.resetScene();
    this.targets?.resetScene();
    this.dev.release('scene');
  }
  /** 关闭光影：再释放全部渲染目标和包内纹理，只留程序。 */
  suspend() {
    this.resetScene();
    this.targets = undefined;
    this.dev.release('targets');
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.targets = undefined;
    this.dev.release('targets');
  }
  /** 上传前固定解包状态，Three 上一次上传可能留下 FLIP_Y 或预乘。 */
  private allocate() {
    const gl = this.gl;
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    if (this.targets) return this.targets;
    try {
      this.targets = new Targets(this.dev, this.pack, this.width, this.height, this.images);
      this.check('allocate');
    } catch (error) { this.targets = undefined; this.dev.release('targets'); throw error; }
    return this.targets;
  }
  private get live() {
    if (!this.targets) throw new Error('Shader targets released');
    return this.targets;
  }
  private check(stage: string) {
    const code = this.gl.getError();
    if (code !== this.gl.NO_ERROR) throw new Error(`${stage}: WebGL 0x${code.toString(16)}`);
  }
  private storage(name: string) {
    const b = this.live;
    const slot = /^(shadow)?colorimg(\d+)$/.exec(name);
    return slot ? b.color(Number(slot[2]), false, !!slot[1]) : b.storage?.images.get(name);
  }
  /** 同一组后处理里，排在 pass 前面的程序翻转过的缓冲 */
  private written(pass: Program): ReadonlySet<number> {
    if (!pass.fullscreen) return NONE;
    if (!this.flipped.size) {
      const { pack } = this;
      const final = pack.programs.get('final');
      for (const group of [pack.setup, pack.begin, pack.prepare, pack.shadowcomp, pack.deferred, [...pack.composite, ...(final ? [final] : [])]]) {
        const done = new Set<number>();
        for (const step of group) {
          this.flipped.set(step, new Set(done));
          if (step.name !== 'final' && !step.computeOnly) for (const i of flips(pack, step.name, outputs(step))) done.add(i);
        }
      }
    }
    return this.flipped.get(pass) ?? NONE;
  }
  private sampler(pass: Program, name: string, target: number, map: Image, writing: Image[]) {
    const b = this.live;
    const group = !pass.fullscreen ? 'gbuffers' : pass.name === 'final' ? 'composite' : pass.name.replace(/\d+$/, '');
    const index = colorIndex(name);
    // 同一组里前面的程序写过这个缓冲以后，读到的就是缓冲，不再是包指定的贴图
    const staged = this.written(pass).has(index) ? undefined : b.custom.get(`texture.${group}.${name}`);
    const custom = staged ?? b.custom.get(`customTexture.${name}`) ?? b.custom.get(`texture.${name}`);
    // 同一个名字可以在这个程序里是三维的自带贴图，在另一个程序里是普通缓冲
    if (custom && (custom.target ?? TARGETS.TEXTURE_2D) === target) return custom;
    const stored = b.storage?.samplers.get(name);
    if (stored) return stored;
    const geometry = !pass.fullscreen;
    // 游戏在几何阶段只提供 colortex4 起的缓冲，更小的编号落在 0 号纹理单元，也就是主贴图
    if (geometry && index >= 0 && index < 4) return map;
    if (index >= 0) {
      const image = b.color(index);
      return writing.includes(image) ? b.black : image;
    }
    if (/^depthtex[0-2]$/.test(name)) return (b.depth[Math.max(Number(name.at(-1)), geometry ? 1 : 0)] ?? b.depth.at(-1)!);
    if (geometry && pass.name.startsWith('shadow') && /^(?:water)?shadow(?:tex[01](?:HW)?)?$/.test(name)) return b.white;
    if (/^shadow(?:tex0(?:HW)?)?$/.test(name)) return b.shadow[0]!;
    if (/^(?:watershadow|shadowtex1(?:HW)?)$/.test(name)) return (b.shadow[1] ?? b.shadow[0]!);
    if (/^shadowcolor[0-7]?$/.test(name)) {
      const image = b.color(Number(name.slice(11)), false, true);
      return writing.includes(image) ? b.black : image;
    }
    if (pass.fullscreen && !/^(?:gdepthtex|lightmap|noisetex)$/.test(name) && target === TARGETS.TEXTURE_2D) {
      // 全屏程序里没有主贴图，tex 和别的没人认领的采样器都是 colortex0
      const image = b.color(0);
      return writing.includes(image) ? b.black : image;
    }
    switch (name) {
      case 'gdepthtex': return b.depth[0]!;
      case 'gtexture': case 'texture': case 'am_texture': case 'tex': return map;
      case 'lightmap': return b.lightmap;
      case 'noisetex': return (b.custom.get('texture.noise') ?? b.noise);
      case 'normals': return b.normal;
      default: return b.black;
    }
  }
  /** cover：不走包的程序，只用原材质画出覆盖率 */
  private draw(draw: Draw, shadow: boolean, cover = false) {
    const { gl, pack } = this;
    const b = this.live;
    const { mesh, info } = draw;
    if (mesh instanceof THREE.InstancedMesh && !mesh.count) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const end = geometry.index?.count ?? geometry.getAttribute('position').count;
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: end, materialIndex: 0 }];
    const modelMatrix = new THREE.Matrix4().makeScale(this.frame.scale, this.frame.scale, this.frame.scale).multiply(mesh.matrixWorld);
    // 镜头灯和正交相机的缩放（glsl.ts 的 amLightCoords、am_position）都按主镜头算，阴影遍也一样。
    const amLampModelView = new THREE.Matrix4().multiplyMatrices(this.frame.view, modelMatrix);
    const modelViewMatrix = shadow ? new THREE.Matrix4().multiplyMatrices(this.shadowView, modelMatrix) : amLampModelView;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(modelViewMatrix);
    const projectionMatrix = shadow ? this.values.shadowProjection! : this.frame.projection;
    const props = pack.config.properties;
    for (const group of groups) {
      const mat = (Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material) as THREE.MeshBasicMaterial | undefined;
      if (!mat?.visible || !mat.opacity) continue;
      const start = Math.max(group.start, geometry.drawRange.start);
      const count = Math.min(group.start + group.count, end, geometry.drawRange.start + geometry.drawRange.count) - start;
      if (count <= 0) continue;
      const pass = cover ? base : shadow ? resolveShadow(info.layer, pack.programs, cutoff(info, mat) > 0)! : resolveLayer(info.layer, pack.programs, cutoff(info, mat) > 0) ?? base;
      let program = this.linked.get(pass);
      if (mesh instanceof THREE.InstancedMesh) {
        if (!this.instanced.has(pass)) this.instanced.set(pass, this.dev.link(pass, true));
        program = this.instanced.get(pass)!;
      }
      const slots = outputs(pass);
      const colors = cover ? [b.coverage] : slots.map(i => b.color(i, false, shadow));
      if (shadow) this.casters.set(program, pass);
      this.dev.retarget(colors, (shadow ? b.shadow : b.depth)[0]!, pass.written);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      if (mat.side === THREE.DoubleSide) gl.disable(gl.CULL_FACE);
      else { gl.enable(gl.CULL_FACE); gl.cullFace(mat.side === THREE.BackSide ? gl.FRONT : gl.BACK); }
      gl.frontFace(mesh.matrixWorld.determinant() < 0 ? gl.CW : gl.CCW);
      const mixed = !shadow && translucent(draw, mat);
      // 游戏里不透明的层淡出时，只混合颜色，法线、材质编号这类附件直接写
      const own = shadow ? [] : slots.map((i, n) => targetNames(i).map((name) => props[`blend.${pass.name}.${name}`]).find(Boolean) ?? (mixed && n > 0 && info.layer !== 'water' ? 'off' : undefined));
      const standard = blend(this.dev, props[`blend.${pass.name}`], mixed, own);
      if (!shadow && !cover && !this.opaque && standard && colors.includes(b.color(0))) this.blended = true;
      if (mat.map?.matrixAutoUpdate) mat.map.updateMatrix();
      const map = b.map(mapOf(mat));
      const values = {
        ...this.values, renderStage: RENDER_STAGES.indexOf(stage[info.layer]), modelViewMatrix, normalMatrix, projectionMatrix, modelMatrix, amLampModelView, amCamera: shadow ? this.shadowRotation : this.frame.rotation,
        entityId: mappedId(pack.config.ids.entity, info.id), blockEntityId: mappedId(pack.config.ids.block, info.id), heldItemId: mappedId(pack.config.ids.item, info.id),
        currentRenderedItemId: info.layer === 'hand' ? mappedId(pack.config.ids.item, info.id) : 0,
        alphaTestRef: Math.max(mat.alphaTest, cutoff(info, mat), 0), amAlphaRef: cutoff(info, mat), amOpacity: surfaceOf(mat).x, amMapMatrix: uvMatrix(mat), atlasSize: [map.width, map.height], entityColor: overlayOf(mat)
      };
      this.dev.bind(program, values, (name, target) => this.sampler(pass, name, target, map, colors), (name) => this.storage(name));
      this.geometry.draw(program, draw, mat, start, count, pass === base || props.oldLighting === 'true');
    }
  }
  /** 画游戏的天空。先于一切几何，只写颜色不写深度 */
  private drawSky({ draw, stage: part, celestial, additive }: SkyPart, turn: THREE.Matrix4) {
    const { gl, pack } = this;
    const b = this.live;
    const pass = resolveLayer(draw.info.layer, pack.programs) ?? base;
    const program = this.linked.get(pass);
    const slots = outputs(pass);
    const colors = slots.map((i) => b.color(i));
    this.dev.target(colors, b.depth[0], pass.written);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    const props = pack.config.properties;
    blend(this.dev, props[`blend.${pass.name}`] ?? (additive ? 'SRC_ALPHA ONE ONE ZERO' : 'off'), false);
    const mat = draw.mesh.material as THREE.MeshBasicMaterial;
    const map = b.map(mat.map);
    const modelMatrix = celestial ? turn : identity;
    const modelViewMatrix = new THREE.Matrix4().multiplyMatrices(this.frame.rotation, modelMatrix);
    // 天空离镜头无限远：不跟随镜头平移，也不需要正交相机的缩放
    this.dev.bind(program, {
      ...this.values, amWarp: 0, renderStage: RENDER_STAGES.indexOf(part), modelViewMatrix, normalMatrix: new THREE.Matrix3().getNormalMatrix(modelViewMatrix),
      projectionMatrix: this.frame.projection, modelMatrix, amLampModelView: modelViewMatrix, amCamera: this.frame.rotation, entityId: -1, blockEntityId: -1, heldItemId: -1, currentRenderedItemId: 0,
      alphaTestRef: 0, amAlphaRef: -1, amOpacity: 1, amMapMatrix: identityUv, atlasSize: [map.width, map.height], entityColor: [0, 0, 0, 0],
    }, (name, target) => this.sampler(pass, name, target, map, colors), (name) => this.storage(name));
    this.geometry.draw(program, draw, mat, 0, draw.mesh.geometry.getAttribute('position').count, true);
  }
  private compute(pass: Program) {
    const { computes } = this;
    if (!computes || !pass.compute?.length) return;
    const b = this.live;
    b.storage?.barrier();
    const { width, height } = pass.name.startsWith('shadow') ? b.shadow[0]! : this;
    computes.run(pass, width, height, (program) => this.dev.bind(program, { ...this.values, modelViewMatrix: identity, projectionMatrix: ortho }, (name, target) => this.sampler(pass, name, target, b.white, []), (name) => this.storage(name)));
    this.check(`${pass.name}.csh`);
  }
  private group(name: string, passes: readonly Program[]) {
    if (passes.length) for (const i of flips(this.pack, `${name}_pre`)) this.live.flip(i, name === 'shadowcomp');
    for (const pass of passes) this.screen(pass);
  }
  private screen(pass: Program) {
    const { gl, pack } = this;
    const b = this.live;
    this.compute(pass);
    if (pass.computeOnly) return;
    b.storage?.barrier();
    const props = pack.config.properties;
    const final = pass.name === 'final';
    const shadow = pass.name.startsWith('shadowcomp');
    const slots = outputs(pass);
    const colors = final ? [b.result] : slots.map(i => b.color(i, true, shadow));
    const { width, height } = colors[0]!;
    this.dev.target(colors, undefined, pass.written);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    blend(this.dev, props[`blend.${pass.name}`], false, slots.map((i) => targetNames(i).map((name) => props[`blend.${pass.name}.${name}`]).find(Boolean)));
    const [scale = 1, x = 0, y = 0] = (props[`scale.${pass.name}`] ?? '1').split(/\s+/).map(Number);
    gl.viewport(Math.round(x * width), Math.round(y * height), Math.round(scale * width), Math.round(scale * height));
    const program = this.linked.get(pass);
    this.dev.bind(program, { ...this.values, modelViewMatrix: identity, projectionMatrix: ortho }, (name, target) => this.sampler(pass, name, target, b.white, colors), (name) => this.storage(name));
    this.geometry.screen(program);
    if (!final) {
      for (const i of slots) b.mip(b.color(i, true, shadow));
      for (const i of flips(pack, pass.name, slots)) b.flip(i, shadow);
    }
    this.check(pass.name);
  }
  /** 包可能在 prepare 或 deferred 里画满天空。在下一批几何混合前，只清掉尚无几何深度的底色。 */
  private clearVoid(beforeGeometry: boolean) {
    const { gl, dev, live: b } = this;
    const color = b.color(0);
    if (beforeGeometry) {
      dev.target([color]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      b.mip(color);
      return;
    }
    dev.target([color], b.depth[0]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const program = this.linked.get(voidMask);
    gl.useProgram(program.handle);
    this.geometry.screen(program);
    b.mip(color);
  }
  /** 包的后处理通常忽略或重写 alpha，在交给它之前还原直通颜色。没有后处理时合并到 resolve。 */
  private restoreForeground() {
    if (!this.blended) return;
    const { gl, dev, live: b } = this;
    const { src, dst } = b.replaceForeground();
    dev.target([dst]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const program = this.linked.get(unpremultiply);
    dev.bind(program, {}, (name) => name === 'coverage' ? b.coverage : src);
    this.geometry.screen(program);
    b.mip(dst);
    this.blended = false;
  }
  /**
   * 阴影遍的输入。预热各遍和高质量的各个样本对着同一时刻，多数包的阴影遍不读帧号，画出来一模一样，沿用上一遍的就行。
   * 读写图像和存储缓冲、读别的缓冲、保留或改写阴影颜色的包不能沿用，返回 undefined。
   */
  private shadowInputs(): Map<string, number[]> | undefined {
    const { pack } = this;
    if (!this.casters.size || pack.shadowcomp.length || pack.programs.get('shadow')?.compute?.length || Object.entries(pack.constants).some(([name, value]) => /^shadowcolor\d+Clear$/.test(name) && value === 'false')) return undefined;
    const inputs = new Map<string, number[]>();
    for (const [program, pass] of this.casters) {
      if (/\bbuffer\b/.test([pass.vertex, pass.fragment, pass.geometry, pass.tessControl, pass.tessEval].join('\n'))) return undefined;
      for (const { name: full, type } of program.uniforms) {
        const name = full.replace(/\[0\]$/, '');
        if (isImage(type) || colorIndex(name) >= 0 || /^(?:depthtex|(?:water)?shadow(?:tex|color|$))/.test(name)) return undefined;
        const value = this.values[name];
        if (value !== undefined) inputs.set(name, [...numbers(value)]);
      }
    }
    return inputs;
  }
  private copyDepth(images: Image[]) {
    if (images.length < 2) return;
    const gl = this.gl;
    const { width, height } = images[0]!;
    this.dev.target([], images[0]);
    const copy = gl.createFramebuffer();
    try {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy);
      gl.drawBuffers([]);
      for (const dst of images.slice(1)) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dst.handle, 0);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      }
    } finally { gl.deleteFramebuffer(copy); }
  }
  /**
   * 画一个子帧。包里的自动曝光、累积等要读上一帧，而画面只能由帧号决定，所以每个输出帧都从清空的历史开始，
   * 对着同一时刻先画固定的几遍（warmup）。第一遍的 frameTime 取得很大，按时间趋近的量（曝光、焦距）很快到位。
   * 同一输出帧的后续子帧接着用前一个子帧的历史，fresh 只在第一个子帧为真。
   * opaque：没有物体的地方画光影自己的天空，整幅输出不透明；否则那里只留越出轮廓的光，其余透明。
   */
  render(target: THREE.WebGLRenderTarget | null, camera: THREE.Camera, draws: Draw[], settings: ShaderScene, t: number, fps: number, fresh = true, points: readonly THREE.Vector4[] = [], opaque = false, { samples = 1, sample = 0, more = false, glow = !opaque }: Sampling = {}) {
    this.opaque = opaque;
    const passes = fresh && this.pack.history ? this.warmup + 1 : 1;
    const b = this.allocate();
    this.geometry.beginFrame();
    this.covered = false;
    this.cast = undefined;
    if (!this.native) {
      this.renderer.setRenderTarget(target);
      this.gl.bindTexture(this.gl.TEXTURE_2D, b.coverage.handle);
      this.gl.copyTexSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, 0, 0, this.width, this.height);
    }
    const spread = fresh && b.storage?.images.size && this.pack.shadowcomp.length ? Math.max(0, SPREAD - this.warmup) : 0;
    const shot = (first: boolean, remaining: number, kind?: PassKind) => this.pass(target, camera, draws, settings, t, fps, first, remaining, points, kind);
    for (let i = -spread; i < passes; i++) {
      this.sample = sample;
      shot(fresh && i === -spread, passes - 1 - i, i < 0 ? 'light' : undefined);
    }
    const blended = this.blended;
    if (samples === 1 && !glow) { this.finish(target, this.shown, undefined, blended); return; }
    this.accumulate(1 / samples, true);
    for (let i = 1; i < samples; i++) {
      this.sample = sample + i;
      shot(false, 0);
      this.accumulate(1 / samples, false);
    }
    if (glow) {
      if (samples > 1) this.accumulate(1, true, b.lit());
      if (more) b.save();
      // 只画一遍：多画几遍，自动曝光会按空场景重新适应，整片背景都被当成光
      shot(false, 0, 'empty');
    }
    this.finish(target, b.average, glow ? { lit: samples > 1 ? b.lit() : b.average, empty: this.shown } : undefined, blended);
    if (glow && more) b.restore();
  }
  /** 在自己的状态里画一个全屏程序，结束后还给 Three */
  private paint(target: THREE.WebGLRenderTarget | null, bind: () => void) {
    const { gl, dev, renderer } = this;
    renderer.setRenderTarget(target);
    const output = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer;
    try {
      gl.bindVertexArray(dev.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.colorMask(true, true, true, true);
      for (const name of [gl.SCISSOR_TEST, gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST]) gl.disable(name);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, output);
      bind();
    } finally {
      for (let i = 0; i < dev.bound; i++) gl.bindSampler(i, null);
      gl.bindVertexArray(null);
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }
  private accumulate(weight: number, first: boolean, into = this.live.average) {
    const { gl, dev, live: b } = this;
    this.paint(null, () => {
      dev.target([into]);
      if (first) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      const program = this.linked.get(average);
      dev.bind(program, { weight }, (name) => name === 'coverage' ? b.coverage : this.shown);
      this.geometry.screen(program);
      this.check('average');
    });
  }
  /** glow：同一个样本有物体和没有物体的两张，用来分出越过轮廓的光 */
  private finish(target: THREE.WebGLRenderTarget | null, result: Image, glow: { lit: Image; empty: Image } | undefined, blended: boolean) {
    const { gl, dev, live: b } = this;
    this.paint(target, () => {
      if (b.encoded) dev.target([b.encoded]);
      gl.viewport(0, 0, this.width, this.height);
      const program = this.linked.get(b.encoded ? encode : resolve);
      dev.bind(program, { blended, opaque: this.opaque, linear: result === b.average, glow: glow ? 1 : 0 }, (name) => name === 'coverage' ? b.coverage : name === 'empty' ? glow?.empty ?? b.black : name === 'lit' ? glow?.lit ?? b.black : result);
      this.geometry.screen(program);
      this.check('resolve');
    });
  }
  private pass(target: THREE.WebGLRenderTarget | null, camera: THREE.Camera, draws: Draw[], settings: ShaderScene, t: number, fps: number, fresh: boolean, remaining: number, points: readonly THREE.Vector4[], kind?: PassKind) {
    const { gl, pack, dev, width, height, renderer } = this;
    /** 没有物体的那一遍，镜头和灯仍照原来的场景算 */
    const visible = kind === 'empty' ? [] : draws;
    const { constants: c } = pack;
    this.blended = false;
    const frame = this.frame = packView(camera, draws);
    const sky = skyAt(t, frame, settings, Number(c.sunPathRotation ?? 0), Number(c.shadowDistance ?? 160), [plane(c.shadowNearPlane, SHADOW_PLANES[0], -frame.far), plane(c.shadowFarPlane, SHADOW_PLANES[1], frame.far)], pack.dimension);
    this.shadowRotation = sky.shadowView;
    this.shadowView = new THREE.Matrix4().multiplyMatrices(sky.shadowView, new THREE.Matrix4().makeTranslation(-frame.eye.x, -frame.eye.y, -frame.eye.z));
    const lamps = this.geometry.lamps(draws, new THREE.Matrix4().multiplyMatrices(frame.view, new THREE.Matrix4().makeScale(frame.scale, frame.scale, frame.scale)), new THREE.Vector3(0, 0, -frame.focus), points);
    const { cameraPosition } = sky.values;
    if (this.live.storage?.images.size) cameraPosition.add(this.geometry.alignment(draws, frame, cameraPosition));
    const whole = cameraPosition.toArray().map(Math.floor), fract = cameraPosition.toArray().map((v) => v - Math.floor(v));
    const inverse = frame.rotation.clone().transpose();
    this.values = {
      ...sky.values,
      amLampPosition: sky.values.amLightPosition, amLampLevel: sky.values.amLightLevel, amWarp: frame.warp, amLamps: lamps,
      [FOG_UNIFORMS.color]: [...sky.values.fogColor, 1], [FOG_UNIFORMS.start]: frame.far * 0.75,
      [FOG_UNIFORMS.end]: frame.far, [FOG_UNIFORMS.density]: 0, fogStart: frame.far * 0.75, fogEnd: frame.far, fogMode: 9729, fogShape: 0, renderStage: 0,
      amAdapt: remaining ? ADAPT : 0, frameTimeCounter: CLOCK + t, frameTime: !remaining ? 1 / fps : !fresh ? SETTLE : 10, frameCounter: Math.floor((CLOCK + t) * fps + 1e-6) - remaining + this.sample,
      viewWidth: width, viewHeight: height, aspectRatio: width / height, near: 0.05, far: frame.far, screenBrightness: 1,
      [CAMERA_POSITION_UNIFORM]: cameraPosition, previousCameraPosition: cameraPosition,
      cameraPositionInt: whole, previousCameraPositionInt: whole, cameraPositionFract: fract, previousCameraPositionFract: fract, chunkOffset: [0, 0, 0],
      gbufferModelView: frame.rotation, gbufferModelViewInverse: inverse,
      gbufferProjection: frame.projection, gbufferProjectionInverse: frame.projection.clone().invert(),
      gbufferPreviousModelView: frame.rotation, gbufferPreviousProjection: frame.projection,
    };
    const input: ExpressionEnv = Object.create(null);
    for (const [name, value] of Object.entries(this.values)) input[name] = value instanceof THREE.Vector3 ? value.toArray() : value instanceof THREE.Matrix3 || value instanceof THREE.Matrix4 ? [...value.elements] : value;
    Object.assign(this.values, pack.config.uniforms(input));
    renderer.setRenderTarget(target);
    try {
      gl.bindVertexArray(dev.vao);
      gl.activeTexture(gl.TEXTURE0);
      const b = this.allocate();
      dev.forgetTarget();
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
      gl.blendEquation(gl.FUNC_ADD);
      const native = this.native;
      if (native && !this.opaque && !kind && !this.covered) {
        this.covered = true;
        dev.target([b.coverage], b.depth[0]);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const draw of draws) this.draw(draw, false, true);
      }
      const inputs = this.cast && visible.length ? this.shadowInputs() : undefined;
      const reuse = !!inputs && inputs.size === this.cast!.size && [...inputs].every(([name, value]) => same(this.cast!.get(name), value));
      b.reset(sky.daylight, sky.values.amLightColor, fresh, this.opaque ? sky.values.fogColor : undefined, reuse);
      b.storage?.reset(fresh);
      if (fresh) for (const pass of pack.setup) this.compute(pass);
      this.group('begin', pack.begin);
      const shadowPass = pack.programs.get('shadow');
      if (shadowPass) this.compute(shadowPass);
      if (shadowPass && !shadowPass.computeOnly && !reuse) {
        this.casters.clear();
        for (const draw of visible) if (!draw.info.layer.startsWith('sky') && draw.info.layer !== 'water') this.draw(draw, true);
        this.copyDepth(b.shadow);
        for (const draw of visible) if (draw.info.layer === 'water') this.draw(draw, true);
        this.cast = visible.length ? this.shadowInputs() : undefined;
      }
      this.group('shadowcomp', pack.shadowcomp);
      if (kind === 'light') return;
      this.group('prepare', pack.prepare);
      b.storage?.barrier();
      const writesColor = (pass: Program) => outputs(pass).includes(0);
      // 保留包在 prepare 里使用的清屏色和其他附件。只在几何即将向场景颜色做混合时去掉底色。
      const mixesColor = (draw: Draw) => materialsOf(draw.mesh).some((mat) => {
        const pass = resolveLayer(draw.info.layer, pack.programs, cutoff(draw.info, mat) > 0) ?? base;
        if (!writesColor(pass)) return false;
        const spec = pack.config.properties[`blend.${pass.name}`];
        return spec ? spec !== 'off' : translucent(draw, mat);
      });
      if (this.opaque) {
        this.sky ??= new Sky(256);
        for (const part of this.sky.parts(sky.values.skyColor, sky.values.fogColor, sky.angle, sky.values.moonPhase, pack.config.properties)) {
          if (pack.dimension === 'overworld' || part.stage === 'SKY') this.drawSky(part, sky.celestial);
        }
      } else if ((c.colortex0ClearColor || pack.prepare.some(writesColor)) && draws.some(mixesColor)) this.clearVoid(true);
      for (const draw of visible) if (draw.info.layer !== 'water') this.draw(draw, false);
      this.copyDepth(b.depth);
      // 只在 deferred 接管场景颜色前反预乘。若它只更新辅助附件，水面仍需在原预乘颜色上混合。
      const deferredColor = pack.deferred.some(writesColor);
      if (deferredColor) this.restoreForeground();
      for (const pass of pack.programs.values()) if (pass.name.startsWith('gbuffers_')) for (const i of outputs(pass)) b.mip(b.color(i));
      this.check('gbuffers');
      this.group('deferred', pack.deferred);
      if (!this.opaque && deferredColor && draws.some(draw => draw.info.layer === 'water' && mixesColor(draw))) this.clearVoid(false);
      for (const draw of visible) if (draw.info.layer === 'water') this.draw(draw, false);
      const final = pack.programs.get('final');
      if (pack.composite.length || final) this.restoreForeground();
      this.group('composite', pack.composite);
      if (final) this.screen(final);
      this.shown = final ? b.result : b.color(0);
      this.check('composite');
    } finally {
      for (let i = 0; i < dev.bound; i++) gl.bindSampler(i, null);
      gl.bindVertexArray(null);
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }
}
