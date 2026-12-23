// 把 Minecraft 光影包的桌面 GLSL（#version 110–460、compatibility / core profile）转成 WebGL2 的 GLSL ES 3.00。
// 输入是 preprocess() 的输出（宏已展开，开头是 #version / #extension 行）；
// 输出不带 #version，Device.link 负责在前面加 #version 300 es 和实例化宏。
//
// 做的事情：
// 1. 固定管线的内建变量换成 Three 的 attribute / uniform（position、normal、uv、modelViewMatrix、projectionMatrix、normalMatrix）
//    和本引擎约定的 attribute（amColor、amLight、mc_Entity、mc_midTexCoord、at_tangent、at_midBlock），定义 AM_INSTANCED 时乘上 instanceMatrix。
// 2. texture2D / shadow2D 等旧函数换成 ES 3.00 的函数或本文件补的同名辅助函数；fma、packUnorm4x8、textureGather 等 ES 3.00 没有的补上。
// 3. attribute / varying、gl_FragData / gl_FragColor / gl_TexCoord 等换成 in / out 变量，片元输出的 location 就是 DRAWBUFFERS / RENDERTARGETS 里的序号。
// 4. 桌面 GLSL 允许 int → float、int → uint 的隐式转换，ES 不允许：做一遍轻量的类型推断，在需要处补 `.0`、`u` 或 float(...)。推断不了的地方原样保留。
// 5. ES 保留的标识符改名；用到 compute、SSBO、image load/store、几何着色器或固定管线光照状态的，抛 GlslError('unsupported')。

import { GlslError, tokenize, type Tok } from './preprocess';
import { compileExpression, type ExpressionEnv, type ExpressionValue } from './expression';

export type ShaderStage = 'vertex' | 'fragment';

/** 转译结果里由引擎提供的几何 attribute（只在 gbuffers / shadow 这类画几何的程序里用；全屏程序只用 position 和 uv）。 */
export const GEOMETRY_ATTRIBUTES = {
  position: 'vec3',
  normal: 'vec3',
  uv: 'vec2',
  /** 顶点色（gl_Color），线性 0–1。 */
  amColor: 'vec4',
  /** 光照贴图坐标（gl_MultiTexCoord1），x 方块光、y 天空光，0–240。 */
  amLight: 'vec2',
  mc_Entity: 'vec4',
  mc_midTexCoord: 'vec4',
  at_tangent: 'vec4',
  at_midBlock: 'vec4',
} as const;

/** 一帧里最多几盏方块光源（amLamps） */
export const LAMPS = 32;

/** 光影包的 cameraPosition 和 Three 自动设置的同名 uniform 冲突，转译后改叫这个名字。 */
export const CAMERA_POSITION_UNIFORM = 'am_cameraPosition';
/** 旧光影包把主贴图叫 `texture`（ES 3.00 里是函数名），转译后改叫这个名字；gtexture、tex 不变。 */
export const TEXTURE_UNIFORM_ALIAS = 'am_texture';
/** gl_Fog 的几个字段换成的 uniform。 */
export const FOG_UNIFORMS = { color: 'am_FogColor', density: 'am_FogDensity', start: 'am_FogStart', end: 'am_FogEnd' } as const;

// ---------------------------------------------------------------------------
// 表

const UNSUPPORTED: Record<string, string> = {};
for (const n of ['imageLoad', 'imageStore', 'imageSize', 'imageAtomicAdd', 'imageAtomicMin', 'imageAtomicMax', 'imageAtomicAnd', 'imageAtomicOr', 'imageAtomicXor', 'imageAtomicExchange', 'imageAtomicCompSwap']) {
  UNSUPPORTED[n] = 'image load/store';
}
for (const p of ['', 'i', 'u']) {
  for (const d of ['1D', '2D', '3D', 'Cube', '2DRect', '1DArray', '2DArray', 'CubeArray', 'Buffer', '2DMS', '2DMSArray']) UNSUPPORTED[`${p}image${d}`] = 'image load/store';
}
for (const n of ['atomicAdd', 'atomicMin', 'atomicMax', 'atomicAnd', 'atomicOr', 'atomicXor', 'atomicExchange', 'atomicCompSwap', 'atomicCounter', 'atomicCounterIncrement', 'atomicCounterDecrement', 'atomic_uint']) {
  UNSUPPORTED[n] = 'atomics / SSBO';
}
for (const n of ['memoryBarrier', 'memoryBarrierBuffer', 'memoryBarrierImage', 'memoryBarrierShared', 'groupMemoryBarrier', 'barrier', 'gl_GlobalInvocationID', 'gl_LocalInvocationID', 'gl_WorkGroupID', 'gl_NumWorkGroups', 'gl_LocalInvocationIndex', 'gl_WorkGroupSize']) {
  UNSUPPORTED[n] = 'compute shader';
}
for (const n of ['EmitVertex', 'EndPrimitive', 'gl_in', 'gl_PrimitiveIDIn', 'gl_Layer', 'gl_ViewportIndex']) UNSUPPORTED[n] = 'geometry shader';
for (const n of ['sampler1D', 'sampler1DShadow', 'sampler1DArray', 'sampler1DArrayShadow', 'isampler1D', 'usampler1D', 'isampler1DArray', 'usampler1DArray', 'texture1D', 'texture1DLod', 'shadow1D', 'shadow1DLod']) {
  UNSUPPORTED[n] = '1D textures';
}
for (const n of ['sampler2DRect', 'sampler2DRectShadow', 'isampler2DRect', 'usampler2DRect', 'texture2DRect', 'shadow2DRect']) UNSUPPORTED[n] = 'rectangle textures';
for (const n of ['samplerBuffer', 'isamplerBuffer', 'usamplerBuffer']) UNSUPPORTED[n] = 'buffer textures';
for (const n of ['sampler2DMS', 'isampler2DMS', 'usampler2DMS', 'sampler2DMSArray', 'isampler2DMSArray', 'usampler2DMSArray']) UNSUPPORTED[n] = 'multisample textures';
for (const n of ['samplerCubeArray', 'samplerCubeArrayShadow', 'isamplerCubeArray', 'usamplerCubeArray']) UNSUPPORTED[n] = 'cube map arrays';
for (const n of ['gl_LightSource', 'gl_FrontMaterial', 'gl_BackMaterial', 'gl_LightModel', 'gl_FrontLightProduct', 'gl_BackLightProduct', 'gl_FrontLightModelProduct', 'gl_BackLightModelProduct', 'gl_ClipPlane', 'gl_Point', 'gl_EyePlaneS', 'gl_EyePlaneT', 'gl_ObjectPlaneS', 'gl_ObjectPlaneT', 'gl_TextureEnvColor']) {
  UNSUPPORTED[n] = 'fixed-function state';
}

/** ES 3.00 保留、桌面 GLSL 里却能当名字用的词。 */
const ES_RESERVED = new Set(
  'coherent volatile restrict readonly writeonly resource patch sample subroutine common partition active asm class union enum typedef template this goto inline noinline public static extern external interface long short half fixed unsigned superp input output hvec2 hvec3 hvec4 fvec2 fvec3 fvec4 sampler3DRect filter sizeof cast namespace using packed'.split(
    ' ',
  ),
);
/** GLSL 1.30 起才是关键字的词；#version 120 及更早的程序可能拿它们当名字。 */
const KEYWORDS_130 = new Set(
  'flat smooth layout uint uvec2 uvec3 uvec4 switch case default isampler2D isampler3D isamplerCube isampler2DArray usampler2D usampler3D usamplerCube usampler2DArray sampler2DArray sampler2DArrayShadow samplerCubeShadow'.split(
    ' ',
  ),
);

/** ES 3.00 的内建函数。用户程序自己定义了同名函数（#version 120 的程序常见）就整体改名。 */
const ES_BUILTIN_FUNCS = new Set(
  'radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod modf min max clamp mix step smoothstep isnan isinf floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat packSnorm2x16 unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16 unpackHalf2x16 length distance dot cross normalize faceforward reflect refract matrixCompMult outerProduct transpose determinant inverse lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not textureSize texture textureProj textureLod textureOffset texelFetch texelFetchOffset textureProjOffset textureLodOffset textureProjLod textureProjLodOffset textureGrad textureGradOffset textureProjGrad textureProjGradOffset dFdx dFdy fwidth'.split(
    ' ',
  ),
);

const TEX_RENAME: Record<string, string> = {
  texture2D: 'texture',
  texture3D: 'texture',
  textureCube: 'texture',
  texture2DArray: 'texture',
  texture2DLod: 'textureLod',
  texture2DLodEXT: 'textureLod',
  texture2DLodARB: 'textureLod',
  texture3DLod: 'textureLod',
  textureCubeLod: 'textureLod',
  textureCubeLodEXT: 'textureLod',
  texture2DArrayLod: 'textureLod',
  texture2DProj: 'textureProj',
  texture3DProj: 'textureProj',
  texture2DProjLod: 'textureProjLod',
  texture2DProjLodEXT: 'textureProjLod',
  texture2DGrad: 'textureGrad',
  texture2DGradARB: 'textureGrad',
  texture2DGradEXT: 'textureGrad',
  texture3DGrad: 'textureGrad',
  texture3DGradARB: 'textureGrad',
  textureCubeGrad: 'textureGrad',
  textureCubeGradARB: 'textureGrad',
  textureCubeGradEXT: 'textureGrad',
  texture2DProjGrad: 'textureProjGrad',
  texture2DProjGradARB: 'textureProjGrad',
  texture2DProjGradEXT: 'textureProjGrad',
  texture2DOffset: 'textureOffset',
  texture2DLodOffset: 'textureLodOffset',
  texelFetch2D: 'texelFetch',
  texelFetch3D: 'texelFetch',
  texelFetch2DArray: 'texelFetch',
  textureSize2D: 'textureSize',
  textureSize3D: 'textureSize',
  dFdxFine: 'dFdx',
  dFdxCoarse: 'dFdx',
  dFdyFine: 'dFdy',
  dFdyCoarse: 'dFdy',
  fwidthFine: 'fwidth',
  fwidthCoarse: 'fwidth',
  shadow2D: 'am_shadow2D',
  shadow2DLod: 'am_shadow2DLod',
  shadow2DProj: 'am_shadow2DProj',
  shadow2DProjLod: 'am_shadow2DProjLod',
};

const SHADOW_HELPERS = `vec4 am_shadow2D(sampler2DShadow s, vec3 c) { return vec4(texture(s, c)); }
vec4 am_shadow2D(sampler2DShadow s, vec3 c, float b) { return vec4(texture(s, c, b)); }
vec4 am_shadow2D(sampler2D s, vec3 c) { return vec4(step(c.z, texture(s, c.xy).r)); }
vec4 am_shadow2DLod(sampler2DShadow s, vec3 c, float l) { return vec4(textureLod(s, c, l)); }
vec4 am_shadow2DLod(sampler2D s, vec3 c, float l) { return vec4(step(c.z, textureLod(s, c.xy, l).r)); }
vec4 am_shadow2DProj(sampler2DShadow s, vec4 c) { return vec4(textureProj(s, c)); }
vec4 am_shadow2DProjLod(sampler2DShadow s, vec4 c, float l) { return vec4(textureProjLod(s, c, l)); }`;

/** ES 3.00 没有、光影包常用的函数。键是原名，值是补上的实现（函数名都加了 am_ 前缀）。 */
/** textureGather 的带偏移版本。Offsets 的每一项取左下那个纹素。 */
function gather(suffix: string, param: string, ...at: [string, string, string, string]) {
  const fetch = (base: string, off: string, c: string) => `texelFetch(s, clamp(i0 + ${base} ${off}, ivec2(0), m), 0)[${c}]`;
  const f = (args: string, c: string) => `vec4 am_textureGather${suffix}(sampler2D s, vec2 uv, ${param}${args}) { ivec2 size = textureSize(s, 0); ivec2 i0 = ivec2(floor(uv * vec2(size) - 0.5)); ivec2 m = size - 1; return vec4(${['ivec2(0, 1)', 'ivec2(1, 1)', 'ivec2(1, 0)', 'ivec2(0, 0)'].map((b, i) => fetch(b, at[i]!, c)).join(', ')}); }`;
  return `${f('', '0')}\n${f(', int c', 'c')}`;
}

const POLYFILLS: Record<string, string> = {
  fma: ['float', 'vec2', 'vec3', 'vec4'].map((t) => `${t} am_fma(${t} a, ${t} b, ${t} c) { return a * b + c; }`).join('\n'),
  ldexp: [
    'float am_ldexp(float x, int e) { return x * exp2(float(e)); }',
    ...[2, 3, 4].map((n) => `vec${n} am_ldexp(vec${n} x, ivec${n} e) { return x * exp2(vec${n}(e)); }`),
  ].join('\n'),
  frexp: [
    'float am_frexp(float x, out int e) { if (x == 0.0) { e = 0; return 0.0; } e = int(floor(log2(abs(x)))) + 1; return x * exp2(float(-e)); }',
    ...[2, 3, 4].map(
      (n) =>
        `vec${n} am_frexp(vec${n} x, out ivec${n} e) { vec${n} r; for (int i = 0; i < ${n}; i++) { int k; r[i] = am_frexp(x[i], k); e[i] = k; } return r; }`,
    ),
  ].join('\n'),
  packUnorm4x8:
    'uint am_packUnorm4x8(vec4 v) { uvec4 b = uvec4(round(clamp(v, 0.0, 1.0) * 255.0)); return b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u); }',
  unpackUnorm4x8: 'vec4 am_unpackUnorm4x8(uint p) { return vec4(uvec4(p, p >> 8u, p >> 16u, p >> 24u) & 255u) / 255.0; }',
  packSnorm4x8:
    'uint am_packSnorm4x8(vec4 v) { uvec4 b = uvec4(ivec4(round(clamp(v, -1.0, 1.0) * 127.0))) & 255u; return b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u); }',
  unpackSnorm4x8:
    'vec4 am_unpackSnorm4x8(uint p) { ivec4 b = ivec4(uvec4(p << 24u, p << 16u, p << 8u, p)) >> 24; return clamp(vec4(b) / 127.0, -1.0, 1.0); }',
  bitfieldExtract: ['int', 'uint', ...[2, 3, 4].flatMap((n) => [`ivec${n}`, `uvec${n}`])]
    .map((t) => `${t} am_bitfieldExtract(${t} v, int o, int b) { return b == 0 ? ${t}(0) : (v << (32 - o - b)) >> (32 - b); }`)
    .join('\n'),
  bitfieldInsert: ['int', 'uint', ...[2, 3, 4].flatMap((n) => [`ivec${n}`, `uvec${n}`])]
    .map((t) => `${t} am_bitfieldInsert(${t} v, ${t} n, int o, int b) { uint m = b >= 32 ? 0xffffffffu : ((1u << b) - 1u) << o; return (v & ${t}(~m)) | ((n << o) & ${t}(m)); }`)
    .join('\n'),
  bitfieldReverse: 'uint am_bitfieldReverse(uint v) { v = ((v >> 1) & 0x55555555u) | ((v & 0x55555555u) << 1); v = ((v >> 2) & 0x33333333u) | ((v & 0x33333333u) << 2); v = ((v >> 4) & 0x0f0f0f0fu) | ((v & 0x0f0f0f0fu) << 4); v = ((v >> 8) & 0x00ff00ffu) | ((v & 0x00ff00ffu) << 8); return (v >> 16) | (v << 16); }',
  bitCount: 'int am_bitCount(uint v) { v = v - ((v >> 1) & 0x55555555u); v = (v & 0x33333333u) + ((v >> 2) & 0x33333333u); return int((((v + (v >> 4)) & 0x0f0f0f0fu) * 0x01010101u) >> 24); }\nint am_bitCount(int v) { return am_bitCount(uint(v)); }',
  textureGatherOffset: gather('Offset', 'ivec2 o', '+ o', '+ o', '+ o', '+ o'),
  textureGatherOffsets: gather('Offsets', 'ivec2 o[4]', '+ o[0] - ivec2(0, 1)', '+ o[1] - ivec2(1, 1)', '+ o[2] - ivec2(1, 0)', '+ o[3]'),
  textureGather: `vec4 am_textureGather(sampler2D s, vec2 uv, int c) {
  ivec2 size = textureSize(s, 0);
  ivec2 i0 = ivec2(floor(uv * vec2(size) - 0.5));
  ivec2 m = size - 1;
  vec4 a = texelFetch(s, clamp(i0 + ivec2(0, 1), ivec2(0), m), 0);
  vec4 b = texelFetch(s, clamp(i0 + ivec2(1, 1), ivec2(0), m), 0);
  vec4 d = texelFetch(s, clamp(i0 + ivec2(1, 0), ivec2(0), m), 0);
  vec4 e = texelFetch(s, clamp(i0, ivec2(0), m), 0);
  return vec4(a[c], b[c], d[c], e[c]);
}
vec4 am_textureGather(sampler2D s, vec2 uv) { return am_textureGather(s, uv, 0); }
vec4 am_textureGather(sampler2DShadow s, vec2 uv, float z) {
  vec2 size = vec2(textureSize(s, 0));
  vec2 p = (floor(uv * size - 0.5) + 0.5) / size;
  vec2 d = 1.0 / size;
  return vec4(texture(s, vec3(p + vec2(0.0, d.y), z)), texture(s, vec3(p + d, z)), texture(s, vec3(p + vec2(d.x, 0.0), z)), texture(s, vec3(p, z)));
}`,
};

const FULLSCREEN_PROJECTION = 'mat4(2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, -2.0, 0.0, -1.0, -1.0, -1.0, 1.0)';
/** 游戏里 gl_TextureMatrix[1]：把 0–240 的光照坐标换到光照贴图的纹素中心，(l + 8) / 256。 */
const LIGHTMAP_MATRIX = 'mat4(0.00390625, 0.0, 0.0, 0.0, 0.0, 0.00390625, 0.0, 0.0, 0.0, 0.0, 0.00390625, 0.0, 0.03125, 0.03125, 0.03125, 1.0)';

// 照 1.17 起的游戏：顶点已经变换到以镜头为原点的世界方向上，模型视图矩阵只有镜头自己（amCamera），chunkOffset 是零。
const WORLD_VERTEX = 'vec4((inverse(amCamera) * AM_MODEL_VIEW * vec4(am_position(), 1.0)).xyz, 1.0)';
const WORLD_NORMAL = 'transpose(mat3(amCamera)) * normalize(AM_NORMAL_MATRIX * normal)';
const worldOffset = (name: string) => `vec4(transpose(mat3(amCamera)) * mat3(AM_MODEL_VIEW) * ${name}.xyz, ${name}.w)`;

/** 用户程序声明了这些 attribute 时，换成由引擎 attribute 推出的全局变量。值是 [画几何时, 全屏程序里] 的 vec4 表达式。 */
const ATTR_SOURCES: Record<string, [string, string]> = {
  mc_Entity: ['mc_Entity', 'vec4(0.0)'],
  mc_midTexCoord: ['mc_midTexCoord', 'vec4(0.0)'],
  at_tangent: [worldOffset('at_tangent'), 'vec4(0.0)'],
  at_midBlock: [worldOffset('at_midBlock'), 'vec4(0.0)'],
  at_velocity: ['vec4(0.0)', 'vec4(0.0)'],
  vaPosition: [WORLD_VERTEX, 'vec4(position, 1.0)'],
  vaColor: ['amColor', 'vec4(1.0)'],
  vaUV0: ['vec4((amMapMatrix * vec3(uv, 1.0)).xy, 0.0, 1.0)', 'vec4(uv, 0.0, 1.0)'],
  vaUV1: ['vec4(0.0, 10.0, 0.0, 1.0)', 'vec4(0.0, 10.0, 0.0, 1.0)'],
  vaUV2: ['vec4(amLight, 0.0, 1.0)', 'vec4(0.0, 0.0, 0.0, 1.0)'],
  vaNormal: [`vec4(${WORLD_NORMAL}, 0.0)`, 'vec4(0.0, 0.0, 1.0, 0.0)'],
};

/** Iris core profile 程序自己声明的 uniform，换成和内建矩阵同一份全局变量。 */
const PROVIDED_UNIFORMS: Record<string, string> = {
  modelViewMatrix: 'am_ModelViewMatrix',
  projectionMatrix: 'am_ProjectionMatrix',
  normalMatrix: 'am_NormalMatrix',
  modelViewMatrixInverse: 'am_ModelViewMatrixInverse',
  projectionMatrixInverse: 'am_ProjectionMatrixInverse',
  textureMatrix: 'am_TextureMatrix[0]',
};

/** 转译后注入的名字。用户程序里同名的变量（常见的是 varying vec3 normal）一律改名，免得重复定义。 */
const INJECTED_NAMES = ['position', 'normal', 'uv', 'amColor', 'amLight', 'instanceMatrix', 'modelViewMatrix', 'projectionMatrix', 'normalMatrix'];

interface MatrixDef {
  type: string;
  deps: string[];
  expr: (stage: ShaderStage, fullscreen: boolean) => string;
}

const MATRICES: Record<string, MatrixDef> = {
  am_ModelViewMatrix: { type: 'mat4', deps: [], expr: (_s, full) => (full ? 'mat4(1.0)' : 'amCamera') },
  am_ProjectionMatrix: { type: 'mat4', deps: [], expr: (_s, full) => (full ? FULLSCREEN_PROJECTION : 'projectionMatrix') },
  am_NormalMatrix: { type: 'mat3', deps: [], expr: (_s, full) => (full ? 'mat3(1.0)' : 'mat3(amCamera)') },
  am_ModelViewProjectionMatrix: {
    type: 'mat4',
    deps: ['am_ProjectionMatrix', 'am_ModelViewMatrix'],
    expr: () => 'am_ProjectionMatrix * am_ModelViewMatrix',
  },
};
for (const base of ['ModelView', 'Projection', 'ModelViewProjection']) {
  const src = `am_${base}Matrix`;
  MATRICES[`am_${base}MatrixInverse`] = { type: 'mat4', deps: [src], expr: () => `inverse(${src})` };
  MATRICES[`am_${base}MatrixTranspose`] = { type: 'mat4', deps: [src], expr: () => `transpose(${src})` };
  MATRICES[`am_${base}MatrixInverseTranspose`] = { type: 'mat4', deps: [src], expr: () => `transpose(inverse(${src}))` };
}

const SAMPLER_PRECISION = [
  'sampler2D',
  'sampler3D',
  'samplerCube',
  'sampler2DShadow',
  'samplerCubeShadow',
  'sampler2DArray',
  'sampler2DArrayShadow',
  'isampler2D',
  'isampler3D',
  'isamplerCube',
  'isampler2DArray',
  'usampler2D',
  'usampler3D',
  'usamplerCube',
  'usampler2DArray',
];

const QUALIFIERS = new Set([
  'const',
  'uniform',
  'in',
  'out',
  'inout',
  'attribute',
  'varying',
  'flat',
  'smooth',
  'centroid',
  'invariant',
  'highp',
  'mediump',
  'lowp',
  'precise',
  'noperspective',
  'buffer',
  'shared',
]);

// ---------------------------------------------------------------------------
// 记号工具

interface Item {
  /** 首尾记号在 sig 里的下标（含）。 */
  a: number;
  b: number;
  /** 函数定义的 `{` 和 `}`。 */
  body?: [number, number];
}

const significant = (t: Tok): boolean => t.k !== 'ws' && t.k !== 'nl' && t.k !== 'comment' && t.k !== 'dir';

/** 按分号和花括号把顶层切成声明、函数定义、函数原型。 */
function splitItems(sig: Tok[]): Item[] {
  const items: Item[] = [];
  let i = 0;
  const n = sig.length;
  while (i < n) {
    const a = i;
    let depth = 0;
    let done = false;
    while (i < n && !done) {
      const v = (sig[i] as Tok).v;
      if (v === '(' || v === '[') depth++;
      else if (v === ')' || v === ']') depth--;
      else if (depth === 0 && v === ';') {
        items.push({ a, b: i });
        done = true;
      } else if (depth === 0 && v === '{') {
        let c = i;
        let braces = 0;
        for (; c < n; c++) {
          const w = (sig[c] as Tok).v;
          if (w === '{') braces++;
          else if (w === '}' && --braces === 0) break;
        }
        if (c >= n) c = n - 1;
        if (i > a && (sig[i - 1] as Tok).v === ')') {
          items.push({ a, b: c, body: [i, c] });
          done = true;
        }
        i = c;
      }
      i++;
    }
    if (!done) items.push({ a, b: n - 1 });
  }
  return items;
}

interface Decl {
  storage?: string;
  layoutLocation?: number;
  hasLayout: boolean;
  /** 类型记号（sig 下标）。 */
  typeIdx: number;
  /** 各声明的名字（sig 下标）。 */
  names: number[];
  /** 修饰词（不含 layout）。 */
  quals: string[];
}

function parseDecl(sig: Tok[], item: Item): Decl | undefined {
  let i = item.a;
  let hasLayout = false;
  let layoutLocation: number | undefined;
  const quals: string[] = [];
  let storage: string | undefined;
  for (;;) {
    const t = sig[i];
    if (!t || i > item.b) return undefined;
    if (t.v === 'layout' && sig[i + 1]?.v === '(') {
      hasLayout = true;
      let j = i + 2;
      let depth = 1;
      for (; j <= item.b && depth > 0; j++) {
        const v = (sig[j] as Tok).v;
        if (v === '(') depth++;
        else if (v === ')') depth--;
        else if (v === 'location' && sig[j + 1]?.v === '=' && sig[j + 2]?.k === 'num') layoutLocation = Number(sig[j + 2]?.v);
      }
      i = j;
      continue;
    }
    if (QUALIFIERS.has(t.v)) {
      quals.push(t.v);
      if (['uniform', 'in', 'out', 'attribute', 'varying', 'const', 'buffer', 'shared'].includes(t.v)) storage = t.v;
      i++;
      continue;
    }
    break;
  }
  const typeTok = sig[i];
  if (!typeTok || typeTok.k !== 'id' || typeTok.v === 'struct' || typeTok.v === 'precision') return undefined;
  const typeIdx = i;
  i++;
  if (sig[i]?.v === '{' || sig[i]?.v === '(') return undefined;
  if (sig[i]?.v === '[') {
    while (i <= item.b && (sig[i] as Tok).v !== ']') i++;
    i++;
  }
  const names: number[] = [];
  let depth = 0;
  let expectName = true;
  for (; i <= item.b; i++) {
    const t = sig[i] as Tok;
    if (t.v === '(' || t.v === '[') depth++;
    else if (t.v === ')' || t.v === ']') depth--;
    else if (depth === 0 && t.v === ',') expectName = true;
    else if (expectName && t.k === 'id') {
      names.push(i);
      expectName = false;
    } else if (depth === 0 && t.v === '=') expectName = false;
  }
  return { storage, layoutLocation, hasLayout, typeIdx, names, quals };
}

interface Hoist {
  name: number;
  /** `=` 到初始化表达式结尾（sig 下标，含）。 */
  from: number;
  to: number;
  /** false 时只去掉初始化（uniform 的默认值由 uniformDefaults 另取）。 */
  keep: boolean;
}

/** 找出一条全局声明里要挪走的初始化。没写长度的数组靠初始化定长，留在原处。 */
function hoistInitializers(sig: Tok[], item: Item, decl: Decl, out: Hoist[]): void {
  const keep = decl.storage === undefined;
  for (let k = 0; k < decl.names.length; k++) {
    const name = decl.names[k] as number;
    let from = -1;
    let i = name + 1;
    let depth = 0;
    for (; i <= item.b; i++) {
      const v = (sig[i] as Tok).v;
      if (depth === 0 && (v === ',' || v === ';')) break;
      if (depth === 0 && v === '=' && from < 0) from = i;
      if (v === '(' || v === '[' || v === '{') depth++;
      else if (v === ')' || v === ']' || v === '}') depth--;
    }
    if (from < 0) continue;
    const head = sig.slice(decl.typeIdx, from).map((t) => t.v).join('');
    if (keep && head.includes('[]')) continue;
    // 只由字面量和类型构造组成的本来就是常量表达式
    if (keep && sig.slice(from + 1, i).every((t) => !/^[A-Za-z_]/.test(t.v) || /^(?:true|false|float|u?int|bool|[iub]?vec[234]|mat[234](?:x[234])?)$/.test(t.v))) continue;
    out.push({ name, from, to: i - 1, keep });
  }
}

/** 按顶层逗号切开，括号里的不算 */
function splitCommas(text: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && !depth) { out.push(text.slice(from, i)); from = i + 1; }
  }
  return [...out, text.slice(from)];
}
const DEFAULT_TYPE = /^(?:(?:bool|u?int|float)|[iub]?vec[234]|mat2)$/;
/** 求值器只有浮点数。整数相除、位运算这些结果会不同的写法不猜，交给调用方报出来 */
function constantValue(expr: string, type: string, env: ExpressionEnv, ints: ReadonlySet<string>): ExpressionValue {
  const text = expr.trim();
  const size = type === 'mat2' ? 4 : Number(/[234]$/.exec(type)?.[0] ?? 1);
  // 最外面的构造函数去掉，逐个分量求值
  const ctor = /^([iub]?vec[234]|mat2|float|u?int|bool)\s*\(([\s\S]*)\)$/.exec(text);
  let parts = [text];
  if (ctor && ctor[1] === type) {
    let depth = 1;
    const inner = ctor[2]!;
    for (const c of inner) { if (c === '(') depth++; else if (c === ')' && --depth === 0) break; }
    if (depth) parts = splitCommas(inner);
  }
  const values = parts.flatMap((part) => {
    const real = (token: string) => /^(?:\d*\.\d*(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+|\d+\.?\d*(?:[eE][+-]?\d+)?[fF])[fF]?$/.test(token) || (/^[A-Za-z_]/.test(token) && Object.hasOwn(env, token) && !ints.has(token));
    for (const m of part.matchAll(/([\w.]+|\))\s*\/\s*([\w.]+|\()/g)) if (!real(m[1]!) && !real(m[2]!)) throw new Error('integer division');
    if (/[%&|^~]|<<|>>/.test(part.replace(/&&|\|\|/g, ''))) throw new Error('integer operator');
    const compiled = compileExpression(part.trim());
    for (const id of compiled.identifiers) if (!Object.hasOwn(env, id)) throw new Error(`not a constant: ${id}`);
    const value = compiled.evaluate(env);
    return (Array.isArray(value) ? value : [Number(value)]).map((v) => {
      if (!Number.isFinite(v)) throw new Error('not finite');
      return /^(?:u?int|[iu]vec)/.test(type) ? Math.trunc(v) : /^b/.test(type) ? Number(v !== 0) : v;
    });
  });
  if (values.length === size) return size === 1 ? values[0]! : values;
  if (values.length !== 1) throw new Error('component count');
  return type === 'mat2' ? [values[0]!, 0, 0, values[0]!] : new Array<number>(size).fill(values[0]!);
}

/**
 * `uniform float x = 1.0;` 的默认值。ES 没有这种写法，链接后由引擎设一次。
 * 常量表达式会算出来，可以引用全局 const；算不了的交给 report，不悄悄变成 0。
 */
export function uniformDefaults(source: string, report?: (message: string) => void): Record<string, number[]> {
  const out: Record<string, number[]> = Object.create(null) as Record<string, number[]>;
  let code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '').replace(/^\s*#.*$/gm, '');
  // 只看全局声明
  while (/\{[^{}]*\}/.test(code)) code = code.replace(/\{[^{}]*\}/g, ';');
  const env: ExpressionEnv = Object.create(null) as ExpressionEnv;
  const ints = new Set<string>();
  for (const m of code.matchAll(/\b(const|uniform)\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]*=[^;]*)/g)) {
    const [, kind, type = '', list = ''] = m;
    for (const item of splitCommas(list)) {
      const d = /^\s*(\w+)\s*(\[[^=]*\])?\s*=([\s\S]+)$/.exec(item);
      if (!d) continue;
      const name = d[1]!;
      try {
        if (d[2] || !DEFAULT_TYPE.test(type)) throw new Error(`${type}${d[2] ?? ''} default`);
        const value = constantValue(d[3]!, type, env, ints);
        if (kind === 'const') {
          env[name] = value;
          if (!/^(?:float|vec|mat)/.test(type)) ints.add(name);
        } else out[name] = Array.isArray(value) ? value : [Number(value)];
      } catch (error) {
        if (kind === 'uniform') report?.(`uniform ${type} ${name} =${d[3]!.replace(/\s+/g, ' ').slice(0, 120)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return out;
}

function intLiteralValue(v: string): number | undefined {
  const s = v.replace(/[uU]$/, '');
  if (/^0[xX][0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^0[0-7]+$/.test(s)) return parseInt(s, 8);
  if (/^\d+$/.test(s)) return Number(s);
  return undefined;
}

// ---------------------------------------------------------------------------
// 主流程

/**
 * 转译一个着色器阶段。
 * @param source preprocess() 的输出。
 * @param fullscreen 全屏程序（deferred、composite、final 等）：位置取 position（0–1 的四边形），矩阵是常量，不需要几何 attribute。
 */
export function translate(source: string, stage: ShaderStage, fullscreen: boolean): string {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\\\n/g, '');
  let version = 110;
  const lines = text.split('\n').map((line) => {
    const m = /^\s*#\s*(version|extension|pragma|line)\b\s*(.*)$/.exec(line);
    if (!m) return line;
    if (m[1] === 'version') version = Number(/^\d+/.exec(m[2] ?? '')?.[0] ?? 110);
    return '';
  });
  const toks: Tok[] = tokenize(lines.join('\n'), true).map((t) =>
    t.k === 'comment' ? { k: 'ws', v: t.v.includes('\n') ? t.v.replace(/[^\n]/g, '') : ' ' } : t,
  );
  const sigIdx: number[] = [];
  toks.forEach((t, i) => {
    if (significant(t)) sigIdx.push(i);
  });
  const sig = sigIdx.map((i) => toks[i] as Tok);
  const n = sig.length;

  // 不支援的能力
  for (let i = 0; i < n; i++) {
    const t = sig[i] as Tok;
    if (t.k !== 'id') continue;
    const reason = UNSUPPORTED[t.v];
    if (reason) throw new GlslError('unsupported', `${reason}: ${t.v}`);
    if (t.v === 'buffer' && sig[i + 1]?.k === 'id' && sig[i + 2]?.v === '{') throw new GlslError('unsupported', `SSBO: buffer ${sig[i + 1]?.v}`);
    if (t.v === 'layout' && sig[i + 1]?.v === '(' && /^(std430|local_size_[xyz])$/.test(sig[i + 2]?.v ?? '')) {
      throw new GlslError('unsupported', `${sig[i + 2]?.v === 'std430' ? 'SSBO' : 'compute shader'}: layout(${sig[i + 2]?.v})`);
    }
  }

  // 顶层结构
  const items = splitItems(sig);
  const rep = new Map<number, string>(); // sig 下标 → 替换文本
  const removeRange = (a: number, b: number, replacement = ''): void => {
    for (let i = a; i <= b; i++) rep.set(i, '');
    rep.set(a, replacement);
  };
  const userFuncs = new Set<string>();
  let mainIdx: number | undefined;
  const aliases = new Map<string, { global: string; type: string; source: string }>();
  const uniformRename = new Map<string, string>();
  const fragOutputs: { item: Item; decl: Decl }[] = [];
  let textureIsSampler = false;
  const hoisted: Hoist[] = [];

  for (const item of items) {
    const first = sig[item.a] as Tok;
    // 函数体后面多写的分号，ES 不收
    if (first.v === ';' && item.a === item.b) {
      rep.set(item.a, '');
      continue;
    }
    if (first.v === 'precision') {
      removeRange(item.a, item.b);
      continue;
    }
    // 函数：第一个顶层 ( 之前没有 =，紧挨着的是名字
    let paren = -1;
    let hasEq = false;
    for (let i = item.a; i <= item.b; i++) {
      const v = (sig[i] as Tok).v;
      if (v === '=' || v === '{') {
        hasEq = v === '=';
        break;
      }
      if (v === '(') {
        paren = i;
        break;
      }
    }
    const nameTok = paren > item.a ? (sig[paren - 1] as Tok) : undefined;
    if (!hasEq && paren > item.a + 0 && nameTok && nameTok.k === 'id' && nameTok.v !== 'layout' && paren - 1 > item.a) {
      userFuncs.add(nameTok.v);
      if (nameTok.v === 'main' && item.body) mainIdx = paren - 1;
      continue;
    }
    const decl = parseDecl(sig, item);
    if (!decl) continue;
    const typeTok = sig[decl.typeIdx] as Tok;
    const names = decl.names.map((i) => (sig[i] as Tok).v);
    if (decl.storage === 'uniform' && names.includes('texture') && typeTok.v.includes('sampler')) textureIsSampler = true;
    // 顶点 attribute 换成全局变量
    if (stage === 'vertex' && (decl.storage === 'attribute' || decl.storage === 'in')) {
      const known = names.filter((nm) => ATTR_SOURCES[nm]);
      if (known.length > 0) {
        for (const nm of known) {
          const src = ATTR_SOURCES[nm] as [string, string];
          aliases.set(nm, { global: `am_a_${nm}`, type: typeTok.v, source: fullscreen ? src[1] : src[0] });
        }
        const rest = names.filter((nm) => !ATTR_SOURCES[nm]);
        removeRange(item.a, item.b, rest.length > 0 ? `in ${typeTok.v} ${rest.join(', ')};` : '');
        continue;
      }
    }
    if (decl.storage === 'uniform') {
      const provided = names.filter((nm) => PROVIDED_UNIFORMS[nm]);
      if (provided.length > 0) {
        for (const nm of provided) uniformRename.set(nm, PROVIDED_UNIFORMS[nm] as string);
        const rest = names.filter((nm) => !PROVIDED_UNIFORMS[nm]);
        removeRange(item.a, item.b, rest.length > 0 ? `uniform ${typeTok.v} ${rest.join(', ')};` : '');
        continue;
      }
    }
    if (stage === 'fragment' && decl.storage === 'out') fragOutputs.push({ item, decl });
    if (decl.storage === undefined || decl.storage === 'uniform') hoistInitializers(sig, item, decl, hoisted);
  }
  if (mainIdx === undefined) throw new GlslError('syntax', 'missing main()');

  // 片元输出补 location：照 Iris，location 就是 DRAWBUFFERS / RENDERTARGETS 里的序号
  {
    const used = new Set<number>();
    for (const o of fragOutputs) if (o.decl.layoutLocation !== undefined) used.add(o.decl.layoutLocation);
    let next = 0;
    for (const o of fragOutputs) {
      if (o.decl.hasLayout) continue;
      const typeText = (sig[o.decl.typeIdx] as Tok).v;
      const parts: string[] = [];
      for (const ni of o.decl.names) {
        while (used.has(next)) next++;
        used.add(next);
        parts.push(`layout(location = ${next}) out ${typeText} ${(sig[ni] as Tok).v};`);
      }
      removeRange(o.item.a, o.item.b, parts.join(' '));
    }
  }

  // 逐个记号改写
  const collisions = new Set([...userFuncs].filter((f) => ES_BUILTIN_FUNCS.has(f) && f !== 'main'));
  const used = new Set<string>(); // 改写后引用到的注入名字
  const fragData = new Set<number>();
  const compatOut = new Set<string>();
  let needFog = false;
  let needTextureMatrix = false;
  let needShadowHelpers = false;
  const polyfills = new Set<string>();
  const vertexMap: Record<string, string> =
    stage === 'vertex'
      ? {
          gl_Vertex: fullscreen ? '(vec4(position, 1.0))' : `(${WORLD_VERTEX})`,
          gl_Normal: fullscreen ? '(vec3(0.0, 0.0, 1.0))' : `(${WORLD_NORMAL})`,
          gl_Color: fullscreen ? '(vec4(1.0))' : 'amColor',
          gl_SecondaryColor: '(vec4(0.0))',
          gl_MultiTexCoord0: fullscreen ? '(vec4(uv, 0.0, 1.0))' : '(vec4((amMapMatrix * vec3(uv, 1.0)).xy, 0.0, 1.0))',
          gl_MultiTexCoord1: fullscreen ? '(vec4(0.0, 0.0, 0.0, 1.0))' : '(vec4(amLight, 0.0, 1.0))',
          gl_MultiTexCoord2: fullscreen ? '(vec4(0.0, 0.0, 0.0, 1.0))' : '(vec4(amLight, 0.0, 1.0))',
          gl_MultiTexCoord3: '(vec4(0.0, 0.0, 0.0, 1.0))',
          gl_MultiTexCoord4: '(vec4(0.0, 0.0, 0.0, 1.0))',
          gl_MultiTexCoord5: '(vec4(0.0, 0.0, 0.0, 1.0))',
          gl_MultiTexCoord6: '(vec4(0.0, 0.0, 0.0, 1.0))',
          gl_MultiTexCoord7: '(vec4(0.0, 0.0, 0.0, 1.0))',
          gl_FogCoord: '0.0',
          gl_FrontColor: 'am_FrontColor',
          gl_FrontSecondaryColor: 'am_FrontSecondaryColor',
          gl_BackColor: 'am_BackColor',
          gl_BackSecondaryColor: 'am_BackSecondaryColor',
          gl_FogFragCoord: 'am_FogFragCoord',
          gl_ClipVertex: 'am_ClipVertex',
          gl_ClipDistance: 'am_ClipDistance',
        }
      : {
          gl_Color: 'am_FrontColor',
          gl_SecondaryColor: 'am_FrontSecondaryColor',
          gl_FogFragCoord: 'am_FogFragCoord',
        };

  for (let i = 0; i < n; i++) {
    if (rep.has(i)) continue;
    const t = sig[i] as Tok;
    if (t.k === 'num') {
      if (/[lL][fF]$/.test(t.v)) rep.set(i, t.v.slice(0, -2));
      continue;
    }
    if (t.k !== 'id') continue;
    const v = t.v;
    const afterDot = i > 0 && (sig[i - 1] as Tok).v === '.';
    const call = sig[i + 1]?.v === '(';
    const set = (s: string): void => {
      rep.set(i, s);
    };
    if (afterDot) {
      // 结构体字段的声明处走下面的通用规则，这里的访问处要和它一致
      if (ES_RESERVED.has(v) || (version < 130 && KEYWORDS_130.has(v))) set(`am_r_${v}`);
      else if (INJECTED_NAMES.includes(v)) set(`am_u_${v}`);
      else if (v.includes('__') || v.startsWith('webgl_') || v.startsWith('_webgl_')) set(`am_x_${v.replace(/__/g, '_u_')}`);
      continue;
    }
    if (i === mainIdx) {
      set('am_main');
      continue;
    }
    if (v === 'gl_FragData' || v === 'gl_TexCoord') {
      const idx = sig[i + 1]?.v === '[' && sig[i + 3]?.v === ']' ? intLiteralValue(sig[i + 2]?.v ?? '') : undefined;
      if (idx === undefined || idx > 7) throw new GlslError('unsupported', `${v} with a non-constant index`);
      const name = v === 'gl_FragData' ? `am_FragData${idx}` : `am_TexCoord${idx}`;
      if (v === 'gl_FragData') fragData.add(idx);
      else compatOut.add(name);
      rep.set(i, name);
      rep.set(i + 1, '');
      rep.set(i + 2, '');
      rep.set(i + 3, '');
      i += 3;
      continue;
    }
    if (v === 'gl_FragColor' && stage === 'fragment') {
      fragData.add(0);
      set('am_FragData0');
      continue;
    }
    if (v === 'gl_Fog') {
      const field = sig[i + 1]?.v === '.' ? sig[i + 2]?.v : undefined;
      const map: Record<string, string> = {
        color: FOG_UNIFORMS.color,
        density: FOG_UNIFORMS.density,
        start: FOG_UNIFORMS.start,
        end: FOG_UNIFORMS.end,
        scale: `(1.0 / (${FOG_UNIFORMS.end} - ${FOG_UNIFORMS.start}))`,
      };
      const r = field === undefined ? undefined : map[field];
      if (r === undefined) throw new GlslError('unsupported', 'fixed-function state: gl_Fog');
      needFog = true;
      rep.set(i, r);
      rep.set(i + 1, '');
      rep.set(i + 2, '');
      i += 2;
      continue;
    }
    if (v === 'gl_TextureMatrix') {
      needTextureMatrix = true;
      set('am_TextureMatrix');
      continue;
    }
    if (v === 'ftransform' && call && sig[i + 2]?.v === ')') {
      if (stage !== 'vertex') throw new GlslError('syntax', 'ftransform() outside the vertex shader');
      used.add('am_ProjectionMatrix');
      rep.set(i, `(am_ProjectionMatrix * ${fullscreen ? 'vec4(position, 1.0)' : '(AM_MODEL_VIEW * vec4(am_position(), 1.0))'})`);
      rep.set(i + 1, '');
      rep.set(i + 2, '');
      i += 2;
      continue;
    }
    if (v.startsWith('gl_') && v.endsWith('Matrix') === false && /^gl_(ModelView|Projection|ModelViewProjection)Matrix(Inverse|Transpose|InverseTranspose)$/.test(v)) {
      const g = `am_${v.slice(3)}`;
      used.add(g);
      set(g);
      continue;
    }
    if (v === 'gl_ModelViewMatrix' || v === 'gl_ProjectionMatrix' || v === 'gl_ModelViewProjectionMatrix' || v === 'gl_NormalMatrix') {
      const g = `am_${v.slice(3)}`;
      used.add(g);
      set(g);
      continue;
    }
    const mapped = vertexMap[v];
    if (mapped !== undefined) {
      if (mapped.startsWith('am_')) compatOut.add(mapped);
      set(mapped);
      continue;
    }
    if (v === 'texture' && !call && (version < 130 || textureIsSampler)) {
      set(TEXTURE_UNIFORM_ALIAS);
      continue;
    }
    if (collisions.has(v)) {
      set(`am_f_${v}`);
      continue;
    }
    const tex = TEX_RENAME[v];
    if (tex !== undefined && call) {
      if (tex.startsWith('am_shadow')) needShadowHelpers = true;
      set(tex);
      continue;
    }
    if (call && POLYFILLS[v] !== undefined && !userFuncs.has(v)) {
      polyfills.add(v);
      set(`am_${v}`);
      continue;
    }
    const alias = aliases.get(v);
    if (alias) {
      set(alias.global);
      continue;
    }
    const ur = uniformRename.get(v);
    if (ur !== undefined) {
      if (ur.startsWith('am_TextureMatrix')) needTextureMatrix = true;
      else used.add(ur);
      set(ur);
      continue;
    }
    if (v === 'cameraPosition') {
      set(CAMERA_POSITION_UNIFORM);
      continue;
    }
    if (INJECTED_NAMES.includes(v)) {
      set(`am_u_${v}`);
      continue;
    }
    if (v === 'attribute') {
      set('in');
      continue;
    }
    if (v === 'varying') {
      set(stage === 'vertex' ? 'out' : 'in');
      continue;
    }
    if (v === 'noperspective' || v === 'precise') {
      set('');
      continue;
    }
    const dbl = /^(d)(vec[234]|mat[234](?:x[234])?)$/.exec(v);
    if (v === 'double' || dbl) {
      set(v === 'double' ? 'float' : (dbl?.[2] as string));
      continue;
    }
    // 驱动在旧版本里也认 `flat in` / `flat varying`（EXT_gpu_shader4），后面紧跟着类型或存储限定时按关键字处理
    if ((v === 'flat' || v === 'smooth') && sig[i + 1]?.k === 'id') continue;
    // 加载器把旧版本的程序都升到 330，所以低版本里写 uint、uvec3 也当类型用
    if (version < 130 && ((v === 'layout' && call) || (/^(?:uint|uvec[234])$/.test(v) && (call || sig[i + 1]?.k === 'id')))) continue;
    if (ES_RESERVED.has(v) || (version < 130 && KEYWORDS_130.has(v))) {
      set(`am_r_${v}`);
      continue;
    }
    if (v.includes('__') || v.startsWith('webgl_') || v.startsWith('_webgl_')) set(`am_x_${v.replace(/__/g, '_u_')}`);
  }

  // 顶点着色器总是输出全部兼容 varying：片元着色器读了 gl_Color / gl_TexCoord 而顶点着色器没写时，
  // 桌面驱动照样链接，WebGL2 会报错。没被片元读的输出链接时会被裁掉，不占 varying 名额。
  if (stage === 'vertex') {
    for (const o of ['am_FrontColor', 'am_FrontSecondaryColor', 'am_FogFragCoord']) compatOut.add(o);
    for (let k = 0; k < 8; k++) compatOut.add(`am_TexCoord${k}`);
  }

  // 拼出正文
  let body = '';
  const inits: string[] = [];
  {
    let si = 0;
    let h = 0;
    for (let ti = 0; ti < toks.length; ti++) {
      const t = toks[ti] as Tok;
      const text = sigIdx[si] === ti ? (rep.get(si++) ?? t.v) : t.v;
      const at = si - 1; // 刚写出的（空白则是它前面的）有效记号
      while (h < hoisted.length && at > (hoisted[h] as Hoist).to) h++;
      const move = hoisted[h];
      if (!move || at < move.from) body += text;
      else if (move.keep) inits[h] = (inits[h] ?? '') + (at === move.from && inits[h] === undefined ? `${rep.get(move.name) ?? (sig[move.name] as Tok).v} ` : '') + text;
    }
  }

  // 依赖的矩阵
  const matOrder: string[] = [];
  const addMat = (name: string): void => {
    const def = MATRICES[name];
    if (!def || matOrder.includes(name)) return;
    def.deps.forEach(addMat);
    matOrder.push(name);
  };
  for (const name of Object.keys(MATRICES)) if (used.has(name)) addMat(name);

  // 包装 main：给全局变量赋值后调用原来的 main
  const wrap: string[] = [];
  for (const name of matOrder) wrap.push(`  ${name} = ${(MATRICES[name] as MatrixDef).expr(stage, fullscreen)};`);
  for (const a of aliases.values()) wrap.push(`  ${a.global} = ${convertVec4(a.source, a.type)};`);
  if (stage === 'vertex') {
    for (const o of [...compatOut].sort()) {
      if (o === 'am_FrontColor') wrap.push(`  am_FrontColor = ${fullscreen ? 'vec4(1.0)' : 'amColor'};`);
      else if (o === 'am_FogFragCoord') wrap.push('  am_FogFragCoord = 0.0;');
      else if (o === 'am_ClipDistance') continue;
      else wrap.push(`  ${o} = vec4(0.0);`);
    }
  }
  // 桌面 GLSL 允许全局变量用 uniform、函数结果等非常量初始化，ES 不允许：声明留在原处，赋值按原顺序放到 main 开头。
  if (inits.some(Boolean)) wrap.push('  am_init();');
  wrap.push('  am_main();');
  const init = inits.some(Boolean) ? `void am_init() {\n${inits.filter(Boolean).map((s) => `  ${s};`).join('\n')}\n}\n` : '';
  const wrapper = `${init}void main() {\n${wrap.join('\n')}\n}\n`;

  // 前言
  const pre: string[] = ['precision highp float;', 'precision highp int;', ...SAMPLER_PRECISION.map((s) => `precision highp ${s};`)];
  const emitted = `${body}\n${wrapper}`;
  const refs = (name: string, textSrc: string): boolean => new RegExp(`\\b${name}\\b`).test(textSrc);
  const helperText = [
    needShadowHelpers ? SHADOW_HELPERS : '',
    ...[...polyfills].sort().map((p) => POLYFILLS[p] as string),
    needTextureMatrix ? `const mat4 am_TextureMatrix[8] = mat4[8](mat4(1.0), ${LIGHTMAP_MATRIX}, mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0));` : '',
  ]
    .filter((s) => s !== '')
    .join('\n');
  const wrapperText = wrap.join('\n');
  const inWrapper = (name: string): boolean => refs(name, wrapperText) || refs(name, helperText);
  // 顶点、法线和矩阵的替换写在包的代码里。包自己的同名变量已经改名，不会混淆
  const injected = (name: string): boolean => inWrapper(name) || refs(name, body);
  // 结构的不同顶点和实例不能共用整块网格原点的照度：画几何的顶点程序只要读了光照坐标，方块光就按每个顶点到镜头灯的距离算。
  // 距离用单独的 amLampModelView（主镜头下的模型视图）量；阴影遍的 modelViewMatrix 属于阴影相机。
  const lamp = stage === 'vertex' && !fullscreen && refs('amLight', emitted);
  const warp = stage === 'vertex' && !fullscreen && refs('am_position', emitted);
  const modelView = stage === 'vertex' && !fullscreen && (injected('AM_MODEL_VIEW') || injected('AM_NORMAL_MATRIX'));
  if (!fullscreen) {
    if (injected('modelViewMatrix') || (stage === 'vertex' && injected('AM_MODEL_VIEW'))) pre.push('uniform mat4 modelViewMatrix;');
    if (injected('amCamera')) pre.push('uniform mat4 amCamera;');
    if (injected('projectionMatrix')) pre.push('uniform mat4 projectionMatrix;');
    if (injected('normalMatrix') || (stage === 'vertex' && injected('AM_NORMAL_MATRIX'))) pre.push('uniform mat3 normalMatrix;');
  }
  if (stage === 'vertex') {
    const all = `${body}\n${wrapperText}`;
    for (const [name, type] of Object.entries(GEOMETRY_ATTRIBUTES)) {
      if (fullscreen && name !== 'position' && name !== 'uv') continue;
      if (refs(name, all) || ((lamp || warp) && name === 'position')) pre.push(`in ${type} ${name};`);
    }
    if (!fullscreen && refs('amMapMatrix', all)) pre.push('uniform mat3 amMapMatrix;');
    if (!fullscreen && refs('amColor', all)) {
      pre.push(
        '#ifdef AM_INSTANCED',
        'in vec3 amInstanceColor;',
        'in float amInstanceOpacity;',
        // 逐实例的颜色是线性值，包的顶点色是 sRGB
        'vec3 am_srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055,c*12.92,lessThanEqual(c,vec3(0.0031308)));}',
        '#define amColor (amColor * vec4(am_srgb(amInstanceColor), amInstanceOpacity))',
        '#endif',
      );
    }
    if (modelView || lamp || warp) pre.push('#ifdef AM_INSTANCED', 'in mat4 instanceMatrix;', '#endif');
    if (modelView) {
      pre.push(
        '#ifdef AM_INSTANCED',
        '#define AM_MODEL_VIEW (modelViewMatrix * instanceMatrix)',
        '#define AM_NORMAL_MATRIX (normalMatrix * transpose(inverse(mat3(instanceMatrix))))',
        '#else',
        '#define AM_MODEL_VIEW modelViewMatrix',
        '#define AM_NORMAL_MATRIX normalMatrix',
        '#endif',
      );
    }
  }
  // 天空光仍取 amLight.y。函数体在 #define 之前，里面的 amLight 指 attribute 本身。
  if (lamp || warp) {
    pre.push(
      'uniform mat4 amLampModelView;',
      '#ifdef AM_INSTANCED',
      '#define AM_LAMP_VIEW (amLampModelView * instanceMatrix)',
      '#else',
      '#define AM_LAMP_VIEW amLampModelView',
      '#endif',
    );
  }
  // 正交相机换成等效透视后，按主镜头的深度缩放 xy，抵消透视（frame.ts）。
  if (warp) {
    pre.push(
      'uniform float amWarp;',
      'vec3 am_position(){if(!(amWarp>0.0))return position; mat4 m=AM_LAMP_VIEW; vec4 p=m*vec4(position,1.0); p.xy*=-p.z*amWarp; return (inverse(m)*p).xyz;}',
    );
  }
  if (lamp) {
    pre.push(
      'uniform vec3 amLampPosition;',
      'uniform float amLampLevel;',
      `uniform vec4 amLamps[${LAMPS}];`,
      // 镜头灯、方块自身的亮度、场景里的发光方块（amLamps，w 是亮度等级，按等级从高到低排，0 为止），取最亮的
      'vec2 amLightCoords(){vec3 p=(AM_LAMP_VIEW*vec4(position,1.0)).xyz; float l=max(amLampLevel-distance(amLampPosition,p),amLight.x/16.0);',
      `for(int i=0;i<${LAMPS}&&amLamps[i].w>0.0;i++)l=max(l,amLamps[i].w-distance(amLamps[i].xyz,p)); return vec2(16.0*clamp(l,0.0,15.0),amLight.y);}`,
      '#define amLight amLightCoords()',
    );
  }
  if (needFog) pre.push(`uniform vec4 ${FOG_UNIFORMS.color};`, `uniform float ${FOG_UNIFORMS.density};`, `uniform float ${FOG_UNIFORMS.start};`, `uniform float ${FOG_UNIFORMS.end};`);
  const io = stage === 'vertex' ? 'out' : 'in';
  for (const o of [...compatOut].sort()) {
    if (o === 'am_BackColor' || o === 'am_BackSecondaryColor' || o === 'am_ClipVertex') pre.push(`vec4 ${o};`);
    else if (o === 'am_ClipDistance') pre.push('float am_ClipDistance[8];');
    else if (o === 'am_FogFragCoord') pre.push(`${io} float am_FogFragCoord;`);
    else pre.push(`${io} vec4 ${o};`);
  }
  for (const k of [...fragData].sort((a, b) => a - b)) pre.push(`layout(location = ${k}) out vec4 am_FragData${k};`);
  for (const name of matOrder) pre.push(`${(MATRICES[name] as MatrixDef).type} ${name};`);
  for (const a of aliases.values()) pre.push(`${a.type} ${a.global};`);
  if (helperText !== '') pre.push(helperText);

  const assembled = `${pre.join('\n')}\n${emitted}`;
  return addImplicitConversions(assembled);
}

/** 分量个数不同的 varying 换成另一头的类型；不能换时返回 undefined */
export function resized(name: string, have: string, type: string): string | undefined {
  const [from, to] = [dimOf(have), dimOf(type)];
  if (from <= 0 || to <= 0 || baseOf(have) !== baseOf(type)) return undefined;
  return to <= from ? `${name}${to < from ? `.${'xyzw'.slice(0, to)}` : ''}` : `${type}(${name}, ${Array.from({ length: to - from }, () => '0').join(', ')})`;
}

/** 一个阶段在全局声明的输入或输出 */
export function globals(source: string, direction: 'in' | 'out') {
  const sig = tokenize(source, true).filter(significant);
  const found = new Map<string, { type: string; flat: boolean; array: string }>();
  for (const item of splitItems(sig)) {
    const decl = item.body ? undefined : parseDecl(sig, item);
    if (!decl || decl.storage !== direction) continue;
    for (const at of decl.names) {
      const array = sig[at + 1]?.v === '[' ? `[${sig[at + 2]?.v}]` : '';
      found.set(sig[at]!.v, { type: sig[decl.typeIdx]!.v, flat: decl.quals.includes('flat'), array });
    }
  }
  return found;
}

/**
 * 两个阶段的 varying 要对得上：桌面驱动容忍片元读了顶点没写的变量，也容忍插值限定不同，ES 链接时直接报错。
 * 缺的在顶点一侧补上并清零，限定以片元为准。类型不同的保留原样，由链接报错。
 */
export function matchVaryings(vertex: string, fragment: string): string {
  const outputs = globals(vertex, 'out');
  const missing: string[] = [];
  const clear: string[] = [];
  const copy: string[] = [];
  for (const [name, { type, flat, array }] of globals(fragment, 'in')) {
    const have = outputs.get(name);
    if (!have) {
      missing.push(`${flat ? 'flat ' : ''}out ${type} ${name}${array};`);
      if (!array) clear.push(`${name} = ${type}(0);`);
      continue;
    }
    if (have.type !== type && !array && !have.array) {
      // 分量个数不同：另写一个片元那边的类型，在顶点 main 的结尾赋值；片元侧的名字跟着换（见 retype）
      const value = resized(name, have.type, type);
      if (value) {
        missing.push(`${flat ? 'flat ' : ''}out ${type} ${RETYPED}${name};`);
        copy.push(`${RETYPED}${name} = ${value};`);
      }
      continue;
    }
    if (have.flat !== flat) {
      const declared = new RegExp(`\\b(?:(?:flat|smooth)\\s+)?out\\s+((?:(?:highp|mediump|lowp)\\s+)?${type}\\s+[^;]*\\b${name}\\b[^;]*;)`);
      vertex = vertex.replace(declared, `${flat ? 'flat ' : ''}out $1`);
    }
  }
  if (!missing.length) return vertex;
  const out = `${missing.join('\n')}\n${vertex}`.replace(/\bvoid main\(\) \{(?![\s\S]*\bvoid main\(\) \{)/, `void main() { ${clear.join(' ')}`);
  return copy.length ? out.replace(/\}\s*$/, `  ${copy.join(' ')}\n}\n`) : out;
}

export const RETYPED = 'am_t_';
/** matchVaryings 给换了类型的 varying 另起了名字，片元程序跟着换。 */
export function retypeVaryings(vertex: string, fragment: string): string {
  for (const [, name] of vertex.matchAll(new RegExp(`\\bout \\w+ ${RETYPED}(\\w+);`, 'g'))) fragment = fragment.replace(new RegExp(`(?<![\\w.])${name}\\b`, 'g'), `${RETYPED}${name}`);
  return fragment;
}

/** 把 vec4 表达式换成声明的 attribute 类型。 */
function convertVec4(src: string, type: string): string {
  if (type === 'vec4') return src;
  const m = /^([iub]?)vec([234])$/.exec(type);
  if (m) {
    const swz = ['xy', 'xyz', 'xyzw'][Number(m[2]) - 2] as string;
    return `${type}((${src}).${swz})`;
  }
  return `${type}((${src}).x)`;
}

// ---------------------------------------------------------------------------
// 隐式类型转换：桌面 GLSL 允许 int → float、int → uint，ES 3.00 不允许。

type Ty = string;
type Base = 'f' | 'i' | 'u' | 'b';

const TYPE_NAMES = new Set([
  'void',
  'bool',
  'int',
  'uint',
  'float',
  'vec2',
  'vec3',
  'vec4',
  'bvec2',
  'bvec3',
  'bvec4',
  'ivec2',
  'ivec3',
  'ivec4',
  'uvec2',
  'uvec3',
  'uvec4',
  'mat2',
  'mat3',
  'mat4',
  'mat2x2',
  'mat2x3',
  'mat2x4',
  'mat3x2',
  'mat3x3',
  'mat3x4',
  'mat4x2',
  'mat4x3',
  'mat4x4',
  ...SAMPLER_PRECISION,
]);

const BUILTIN_VARS: Record<string, Ty> = {
  gl_Position: 'vec4',
  gl_PointSize: 'float',
  gl_FragCoord: 'vec4',
  gl_FrontFacing: 'bool',
  gl_FragDepth: 'float',
  gl_PointCoord: 'vec2',
  gl_VertexID: 'int',
  gl_InstanceID: 'int',
};

const canonical = (t: Ty): Ty => (/^mat([234])x\1$/.test(t) ? t.slice(0, 4) : t);

function baseOf(t: Ty): Base | undefined {
  if (t === 'float' || /^vec[234]$/.test(t) || /^mat[234](x[234])?$/.test(t)) return 'f';
  if (t === 'int' || /^ivec[234]$/.test(t)) return 'i';
  if (t === 'uint' || /^uvec[234]$/.test(t)) return 'u';
  if (t === 'bool' || /^bvec[234]$/.test(t)) return 'b';
  return undefined;
}

/** 标量 1，向量 N，其余 0。 */
function dimOf(t: Ty): number {
  if (t === 'float' || t === 'int' || t === 'uint' || t === 'bool') return 1;
  const m = /^[ibu]?vec([234])$/.exec(t);
  return m ? Number(m[1]) : 0;
}

const isMat = (t: Ty): boolean => /^mat/.test(t);

function vecType(base: Base, n: number): Ty {
  if (n === 1) return { f: 'float', i: 'int', u: 'uint', b: 'bool' }[base];
  return `${{ f: '', i: 'i', u: 'u', b: 'b' }[base]}vec${n}`;
}

function arithResult(a: Ty, b: Ty, multiply = false): Ty {
  if (a === '?' || b === '?') return '?';
  if (multiply) {
    // matCxR：C 列 R 行
    const [ma, mb] = [a, b].map((t) => /^mat([234])(?:x([234]))?$/.exec(t));
    const rows = ma ? (ma[2] ?? ma[1]) : undefined;
    if (ma && mb) return canonical(`mat${mb[1]}x${rows}`);
    if (ma && dimOf(b) > 1) return `vec${rows}`;
    if (mb && dimOf(a) > 1) return `vec${mb[1]}`;
  }
  if (a === b) return a;
  if (isMat(a) && dimOf(b) > 1) return b;
  if (dimOf(a) > 1 && isMat(b)) return a;
  if (isMat(a)) return a;
  if (isMat(b)) return b;
  return dimOf(a) >= dimOf(b) ? a : b;
}

function indexType(t: Ty): Ty {
  if (t.endsWith('[]')) return t.slice(0, -2);
  const v = /^([ibu]?)vec[234]$/.exec(t);
  if (v) return vecType(((v[1] as string) || 'f') as Base, 1);
  const m = /^mat([234])(?:x([234]))?$/.exec(t);
  if (m) return `vec${m[2] ?? m[1]}`;
  return '?';
}

interface Node {
  s: number;
  e: number;
  ty: Ty;
  lit?: 'int' | 'uint' | 'float';
  child?: Node;
  isConst: boolean;
}

interface Sym {
  ty: Ty;
  isConst: boolean;
}

interface Overload {
  ret: Ty;
  params: { ty: Ty; out: boolean }[];
}

type Edit = { kind: 'pre' | 'suf' | 'rep'; at: number; text: string };

const GEN_FUNCS = new Set(
  'radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod min max clamp mix step smoothstep length distance dot cross normalize faceforward reflect refract isnan isinf lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual dFdx dFdy fwidth'.split(
    ' ',
  ),
);
/** 有整数重载的通用函数，其余的参数全是整数时要转成浮点。 */
const INT_FUNCS = new Set('abs sign min max clamp mix lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual'.split(' '));
const TEX_FLOAT_ARGS: Record<string, number[]> = {
  texture: [2],
  textureProj: [2],
  textureLod: [2],
  textureProjLod: [2],
  textureOffset: [3],
  textureProjOffset: [3],
  textureLodOffset: [2],
  textureProjLodOffset: [2],
};
const TEX_FUNCS = new Set([...Object.keys(TEX_FLOAT_ARGS), 'texelFetch', 'texelFetchOffset', 'textureGrad', 'textureGradOffset', 'textureProjGrad', 'textureProjGradOffset']);

class ParseFail extends Error {}

class Typer {
  private pos = 0;
  private limit = 0;
  private readonly scopes: Map<string, Sym>[] = [new Map()];
  private readonly structs = new Map<string, [string, Ty][]>();
  private readonly funcs = new Map<string, Overload[]>();
  readonly edits: Edit[] = [];
  private ret: Ty = 'void';

  constructor(private readonly t: Tok[]) {}

  run(): void {
    for (const item of splitItems(this.t)) {
      const mark = this.edits.length;
      this.pos = item.a;
      this.limit = item.b;
      try {
        this.external();
      } catch (e) {
        if (!(e instanceof ParseFail)) throw e;
        this.edits.length = mark;
        while (this.scopes.length > 1) this.scopes.pop();
      }
    }
  }

  // ---- 记号
  private peek(k = 0): Tok | undefined {
    const i = this.pos + k;
    return i <= this.limit ? this.t[i] : undefined;
  }
  private next(): Tok {
    const t = this.peek();
    if (!t) throw new ParseFail();
    this.pos++;
    return t;
  }
  private accept(v: string): boolean {
    if (this.peek()?.v === v) {
      this.pos++;
      return true;
    }
    return false;
  }
  private expect(v: string): void {
    if (!this.accept(v)) throw new ParseFail();
  }
  private skipBrackets(): void {
    // 当前在 [ 上，跳到配对的 ] 之后
    let depth = 0;
    do {
      const v = this.next().v;
      if (v === '[') depth++;
      else if (v === ']') depth--;
    } while (depth > 0);
  }

  private isType(v: string | undefined): boolean {
    return v !== undefined && (TYPE_NAMES.has(v) || this.structs.has(v));
  }
  private lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = (this.scopes[i] as Map<string, Sym>).get(name);
      if (s) return s;
    }
    const b = BUILTIN_VARS[name];
    return b ? { ty: b, isConst: false } : undefined;
  }
  private declare(name: string, sym: Sym): void {
    (this.scopes[this.scopes.length - 1] as Map<string, Sym>).set(name, sym);
  }

  // ---- 改写
  private convert(node: Node, target: 'f' | 'u'): void {
    if (node.lit === 'int') {
      const tok = this.t[node.s] as Tok;
      const value = intLiteralValue(tok.v);
      if (target === 'f') this.edits.push({ kind: 'rep', at: node.s, text: `${value ?? 0}.0` });
      else this.edits.push({ kind: 'rep', at: node.s, text: `${tok.v.replace(/[uU]$/, '')}u` });
      node.lit = target === 'f' ? 'float' : 'uint';
    } else if (node.child) {
      this.convert(node.child, target);
    } else {
      const ty = vecType(target, dimOf(node.ty) || 1);
      this.edits.push({ kind: 'pre', at: node.s, text: `${ty}(` }, { kind: 'suf', at: node.e, text: ')' });
    }
    node.ty = vecType(target, dimOf(node.ty) || 1);
  }
  /** 赋值、初始化、传参、return：目标是浮点、值是整数时补转换。 */
  private fit(target: Ty, node: Node): void {
    const tb = baseOf(target);
    const nb = baseOf(node.ty);
    const d = dimOf(target);
    if (d > 1 && dimOf(node.ty) > d && tb === nb) this.truncate(node, d);
    if (d === 0 || d !== dimOf(node.ty)) return;
    if (tb === 'f' && (nb === 'i' || nb === 'u')) this.convert(node, 'f');
    else if (tb === 'u' && nb === 'i') this.convert(node, 'u');
  }
  /** NVIDIA 驱动允许长向量隐式截短，有包依赖它：换成显式的构造。 */
  private truncate(node: Node, dim: number): void {
    const ty = vecType(baseOf(node.ty) ?? 'f', dim);
    this.edits.push({ kind: 'pre', at: node.s, text: `${ty}(` }, { kind: 'suf', at: node.e, text: ')' });
    node.ty = ty;
  }
  /**
   * case 以 discard 收尾时换成一定成立的条件 discard，再补 break。GLSL 不需要，但 ANGLE 译成 HLSL 后编译器会报“case 没有 break”，
   * 而且到第一次绘制才报，整个 WebGL 上下文随之丢失。discard 不带条件时，ANGLE 会把后面的 break 当成走不到的代码删掉。
   */
  private endCase(from: number): void {
    const next = this.peek()?.v;
    if (next !== 'case' && next !== 'default' && next !== '}') return;
    const block = this.t[from]?.v === '{';
    const end = this.pos - (block ? 2 : 1);
    if (this.t[end]?.v === ';' && this.t[end - 1]?.v === 'discard' && (block || end - 1 === from)) {
      this.edits.push({ kind: 'pre', at: end - 1, text: 'if (gl_FragCoord.x > -1.0) ' }, { kind: 'suf', at: end, text: ' break;' });
    }
  }
  /**
   * 向量构造的几个参数整数、浮点混用时统一成分量的类型。同一个程序里既有 ivec2(float, int) 又有 ivec2(int, float) 时，
   * ANGLE 生成两个分不清的 HLSL 重载，后果同上。
   */
  private unify(ty: Ty, args: Node[]): void {
    const base = baseOf(ty);
    if (!base || dimOf(ty) < 2 || args.length < 2 || new Set(args.map((x) => baseOf(x.ty))).size < 2) return;
    for (const x of args) {
      const own = baseOf(x.ty);
      if (!own || own === base || dimOf(x.ty) !== 1) continue;
      if (own !== 'b' && (base === 'f' || (base === 'u' && own === 'i'))) this.convert(x, base);
      else this.edits.push({ kind: 'pre', at: x.s, text: `${vecType(base, 1)}(` }, { kind: 'suf', at: x.e, text: ')' });
    }
  }
  /** 二元运算两边类型不同时补转换。 */
  private mix(l: Node, r: Node, arithmetic = false): void {
    const [ld, rd] = [dimOf(l.ty), dimOf(r.ty)];
    if (arithmetic && ld > 1 && rd > 1 && ld !== rd) this.truncate(ld > rd ? l : r, Math.min(ld, rd));
    const lb = baseOf(l.ty);
    const rb = baseOf(r.ty);
    if (lb === 'f' && (rb === 'i' || rb === 'u')) this.convert(r, 'f');
    else if (rb === 'f' && (lb === 'i' || lb === 'u')) this.convert(l, 'f');
    else if (lb === 'u' && rb === 'i') this.convert(r, 'u');
    else if (rb === 'u' && lb === 'i') this.convert(l, 'u');
  }

  // ---- 声明
  private qualifiers(): { isConst: boolean; constAt?: number; out: boolean } {
    let isConst = false;
    let constAt: number | undefined;
    let out = false;
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.v === 'layout' && this.peek(1)?.v === '(') {
        this.pos++;
        let depth = 0;
        do {
          const v = this.next().v;
          if (v === '(') depth++;
          else if (v === ')') depth--;
        } while (depth > 0);
        continue;
      }
      if (!QUALIFIERS.has(t.v)) break;
      if (t.v === 'const') {
        isConst = true;
        constAt = this.pos;
      }
      if (t.v === 'out' || t.v === 'inout') out = true;
      this.pos++;
    }
    return { isConst, constAt, out };
  }

  private typeSpec(): Ty {
    const t = this.next();
    if (t.k !== 'id') throw new ParseFail();
    let ty = canonical(t.v);
    if (this.peek()?.v === '[') {
      this.skipBrackets();
      ty += '[]';
    }
    return ty;
  }

  private struct(): Ty {
    this.expect('struct');
    const name = this.peek()?.k === 'id' ? this.next().v : `am_anon_${this.pos}`;
    this.expect('{');
    const fields: [string, Ty][] = [];
    while (!this.accept('}')) {
      this.qualifiers();
      const ty = this.typeSpec();
      do {
        const fname = this.next().v;
        let fty = ty;
        if (this.peek()?.v === '[') {
          this.skipBrackets();
          fty = ty.endsWith('[]') ? ty : `${ty}[]`;
        }
        fields.push([fname, fty]);
      } while (this.accept(','));
      this.expect(';');
    }
    this.structs.set(name, fields);
    return name;
  }

  private declarators(ty: Ty, q: { isConst: boolean; constAt?: number }, local: boolean): void {
    do {
      const name = this.next();
      if (name.k !== 'id') throw new ParseFail();
      let vty = ty;
      if (this.peek()?.v === '[') {
        this.skipBrackets();
        vty = ty.endsWith('[]') ? ty : `${ty}[]`;
      }
      let isConst = q.isConst;
      if (this.accept('=')) {
        const init = this.assign();
        this.fit(vty, init);
        if (isConst && local && !init.isConst && q.constAt !== undefined) {
          // GLSL 4.20 起允许 const 局部变量用非常量初始化，ES 不允许：去掉 const。
          this.edits.push({ kind: 'rep', at: q.constAt, text: '' });
          isConst = false;
        }
      }
      this.declare(name.v, { ty: vty, isConst });
    } while (this.accept(','));
    this.expect(';');
  }

  private external(): void {
    const first = this.peek();
    if (!first) return;
    if (first.v === ';') {
      this.pos++;
      return;
    }
    if (first.v === 'precision' || (first.v === 'invariant' && this.peek(2)?.v === ';')) return;
    const q = this.qualifiers();
    if (this.peek()?.v === 'struct') {
      const name = this.struct();
      if (this.accept(';')) return;
      this.declarators(name, q, false);
      return;
    }
    if (this.peek()?.v === ';') return;
    const ty = this.typeSpec();
    if (this.peek()?.v === '{') {
      // 接口块（uniform Block { … } inst;）
      this.pos++;
      const fields: [string, Ty][] = [];
      while (!this.accept('}')) {
        this.qualifiers();
        const fty = this.typeSpec();
        do {
          const fname = this.next().v;
          let t2 = fty;
          if (this.peek()?.v === '[') {
            this.skipBrackets();
            t2 = `${fty}[]`;
          }
          fields.push([fname, t2]);
        } while (this.accept(','));
        this.expect(';');
      }
      this.structs.set(ty, fields);
      if (this.peek()?.k === 'id') this.declarators(ty, q, false);
      else {
        for (const [f, fty] of fields) this.declare(f, { ty: fty, isConst: false });
        this.accept(';');
      }
      return;
    }
    if (this.peek()?.k === 'id' && this.peek(1)?.v === '(') {
      this.func(ty);
      return;
    }
    this.declarators(ty, q, false);
  }

  private func(ret: Ty): void {
    const name = this.next().v;
    this.expect('(');
    const params: { name?: string; ty: Ty; out: boolean }[] = [];
    if (this.peek()?.v === 'void' && this.peek(1)?.v === ')') this.pos++;
    while (!this.accept(')')) {
      const q = this.qualifiers();
      let ty = this.typeSpec();
      let pname: string | undefined;
      if (this.peek()?.k === 'id') pname = this.next().v;
      if (this.peek()?.v === '[') {
        this.skipBrackets();
        ty = ty.endsWith('[]') ? ty : `${ty}[]`;
      }
      params.push({ name: pname, ty, out: q.out });
      if (!this.accept(',')) {
        this.expect(')');
        break;
      }
    }
    const list = this.funcs.get(name) ?? [];
    const sigKey = params.map((p) => p.ty).join(',');
    if (!list.some((o) => o.params.map((p) => p.ty).join(',') === sigKey)) list.push({ ret, params: params.map((p) => ({ ty: p.ty, out: p.out })) });
    this.funcs.set(name, list);
    if (this.accept(';')) return;
    this.ret = ret;
    this.scopes.push(new Map());
    for (const p of params) if (p.name) this.declare(p.name, { ty: p.ty, isConst: false });
    this.compound();
    this.scopes.pop();
  }

  // ---- 语句
  private compound(): void {
    this.expect('{');
    this.scopes.push(new Map());
    while (!this.accept('}')) this.statement();
    this.scopes.pop();
  }

  private isDeclStart(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.v === 'struct' || t.v === 'const' || t.v === 'highp' || t.v === 'mediump' || t.v === 'lowp' || t.v === 'precise') return true;
    if (t.k !== 'id' || !this.isType(t.v)) return false;
    const n1 = this.peek(1);
    if (n1?.k === 'id') return true;
    if (n1?.v === '[') {
      let k = 1;
      let depth = 0;
      for (;;) {
        const v = this.peek(k)?.v;
        if (v === undefined) return false;
        if (v === '[') depth++;
        else if (v === ']' && --depth === 0) break;
        k++;
      }
      return this.peek(k + 1)?.k === 'id';
    }
    return false;
  }

  private localDecl(): void {
    const q = this.qualifiers();
    if (this.peek()?.v === 'struct') {
      const name = this.struct();
      if (this.accept(';')) return;
      this.declarators(name, q, true);
      return;
    }
    const ty = this.typeSpec();
    this.declarators(ty, q, true);
  }

  private statement(): void {
    const t = this.peek();
    if (!t) throw new ParseFail();
    switch (t.v) {
      case '{':
        this.compound();
        return;
      case ';':
        this.pos++;
        return;
      case 'if':
        this.pos++;
        this.expect('(');
        this.expr();
        this.expect(')');
        this.statement();
        if (this.accept('else')) this.statement();
        return;
      case 'for':
        this.pos++;
        this.expect('(');
        this.scopes.push(new Map());
        if (!this.accept(';')) {
          if (this.isDeclStart()) this.localDecl();
          else {
            this.expr();
            this.expect(';');
          }
        }
        if (!this.accept(';')) {
          this.expr();
          this.expect(';');
        }
        if (!this.accept(')')) {
          this.expr();
          this.expect(')');
        }
        this.statement();
        this.scopes.pop();
        return;
      case 'while':
        this.pos++;
        this.expect('(');
        this.expr();
        this.expect(')');
        this.statement();
        return;
      case 'do':
        this.pos++;
        this.statement();
        this.expect('while');
        this.expect('(');
        this.expr();
        this.expect(')');
        this.expect(';');
        return;
      case 'switch':
        this.pos++;
        // 桌面 GLSL 允许 switch(uint) 配 int 的 case，ES 要求类型一致：都转成 int
        this.edits.push({ kind: 'suf', at: this.pos, text: 'int(' });
        this.expect('(');
        this.expr();
        this.edits.push({ kind: 'pre', at: this.pos, text: ')' });
        this.expect(')');
        this.expect('{');
        this.scopes.push(new Map());
        while (!this.accept('}')) {
          if (this.accept('case')) {
            this.edits.push({ kind: 'pre', at: this.pos, text: 'int(' });
            this.expr();
            this.edits.push({ kind: 'pre', at: this.pos, text: ')' });
            this.expect(':');
          } else if (this.accept('default')) this.expect(':');
          else {
            const from = this.pos;
            this.statement();
            this.endCase(from);
          }
        }
        this.scopes.pop();
        return;
      case 'return':
        this.pos++;
        if (!this.accept(';')) {
          const v = this.expr();
          this.fit(this.ret, v);
          this.expect(';');
        }
        return;
      case 'break':
      case 'continue':
      case 'discard':
        this.pos++;
        this.expect(';');
        return;
      default:
        if (this.isDeclStart()) {
          this.localDecl();
          return;
        }
        this.expr();
        this.expect(';');
    }
  }

  // ---- 表达式
  private expr(): Node {
    let n = this.assign();
    while (this.accept(',')) {
      const r = this.assign();
      n = { s: n.s, e: r.e, ty: r.ty, isConst: n.isConst && r.isConst };
    }
    return n;
  }

  private assign(): Node {
    const lhs = this.ternary();
    const op = this.peek()?.v;
    if (op === '=' || op === '+=' || op === '-=' || op === '*=' || op === '/=' || op === '%=' || op === '&=' || op === '|=' || op === '^=' || op === '<<=' || op === '>>=') {
      this.pos++;
      const rhs = this.assign();
      const lb = baseOf(lhs.ty);
      const rb = baseOf(rhs.ty);
      if (op === '=') this.fit(lhs.ty, rhs);
      else if (op === '+=' || op === '-=' || op === '*=' || op === '/=') {
        if (lb === 'f' && (rb === 'i' || rb === 'u')) this.convert(rhs, 'f');
        else if (lb === 'u' && rb === 'i') this.convert(rhs, 'u');
      } else if (op !== '<<=' && op !== '>>=' && lb === 'u' && rb === 'i') this.convert(rhs, 'u');
      return { s: lhs.s, e: rhs.e, ty: lhs.ty, isConst: false };
    }
    return lhs;
  }

  private ternary(): Node {
    const c = this.binary(1);
    if (!this.accept('?')) return c;
    const a = this.assign();
    this.expect(':');
    const b = this.assign();
    this.mix(a, b);
    return { s: c.s, e: b.e, ty: a.ty === '?' ? b.ty : a.ty, isConst: c.isConst && a.isConst && b.isConst };
  }

  private binary(min: number): Node {
    let left = this.unary();
    for (;;) {
      const op = this.peek();
      const prec = op && op.k === 'punct' ? BIN_PREC[op.v] : undefined;
      if (prec === undefined || prec < min) return left;
      this.pos++;
      const right = this.binary(prec + 1);
      const v = (op as Tok).v;
      let ty: Ty;
      if (v === '&&' || v === '||' || v === '^^') ty = 'bool';
      else if (v === '<<' || v === '>>') ty = left.ty;
      else {
        this.mix(left, right, prec >= 10);
        ty = prec === 7 || prec === 8 ? 'bool' : arithResult(left.ty, right.ty, v === '*');
      }
      left = { s: left.s, e: right.e, ty, isConst: left.isConst && right.isConst };
    }
  }

  private unary(): Node {
    const t = this.peek();
    if (!t) throw new ParseFail();
    if (t.v === '-' || t.v === '+') {
      const s = this.pos;
      this.pos++;
      const c = this.unary();
      return { s, e: c.e, ty: c.ty, child: c, isConst: c.isConst };
    }
    if (t.v === '!' || t.v === '~' || t.v === '++' || t.v === '--') {
      const s = this.pos;
      this.pos++;
      const c = this.unary();
      return { s, e: c.e, ty: t.v === '!' ? 'bool' : c.ty, isConst: c.isConst && (t.v === '!' || t.v === '~') };
    }
    return this.postfix();
  }

  private postfix(): Node {
    let n = this.primary();
    for (;;) {
      const v = this.peek()?.v;
      if (v === '[') {
        this.pos++;
        const idx = this.expr();
        this.expect(']');
        n = { s: n.s, e: this.pos - 1, ty: indexType(n.ty), isConst: n.isConst && idx.isConst };
      } else if (v === '.') {
        this.pos++;
        const f = this.next().v;
        if (f === 'length' && this.peek()?.v === '(') {
          this.expect('(');
          this.expect(')');
          n = { s: n.s, e: this.pos - 1, ty: 'int', isConst: true };
          continue;
        }
        let ty: Ty = '?';
        const fields = this.structs.get(n.ty);
        if (fields) ty = fields.find(([name]) => name === f)?.[1] ?? '?';
        else {
          const vm = /^([ibu]?)vec[234]$/.exec(n.ty);
          if (vm && /^([xyzw]+|[rgba]+|[stpq]+)$/.test(f) && f.length <= 4) ty = vecType(((vm[1] as string) || 'f') as Base, f.length);
          else if ((n.ty === 'float' || n.ty === 'int') && /^[xrs]+$/.test(f)) ty = f.length === 1 ? n.ty : vecType(baseOf(n.ty) as Base, f.length);
        }
        n = { s: n.s, e: this.pos - 1, ty, isConst: n.isConst };
      } else if (v === '++' || v === '--') {
        this.pos++;
        n = { s: n.s, e: this.pos - 1, ty: n.ty, isConst: false };
      } else return n;
    }
  }

  private args(): Node[] {
    this.expect('(');
    const list: Node[] = [];
    if (this.accept(')')) return list;
    if (this.peek()?.v === 'void' && this.peek(1)?.v === ')') {
      this.pos += 2;
      return list;
    }
    do list.push(this.assign());
    while (this.accept(','));
    this.expect(')');
    return list;
  }

  private primary(): Node {
    const s = this.pos;
    const t = this.next();
    if (t.k === 'num') {
      const isFloat = !/^0[xX]/.test(t.v) && (/[.eE]/.test(t.v) || /[fF]$/.test(t.v));
      const isUint = !isFloat && /[uU]$/.test(t.v);
      const lit = isFloat ? 'float' : isUint ? 'uint' : 'int';
      return { s, e: s, ty: lit, lit, isConst: true };
    }
    if (t.v === 'true' || t.v === 'false') return { s, e: s, ty: 'bool', isConst: true };
    if (t.v === '(') {
      const c = this.expr();
      this.expect(')');
      return { s, e: this.pos - 1, ty: c.ty, child: c, isConst: c.isConst };
    }
    if (t.k !== 'id') throw new ParseFail();
    if (this.isType(t.v)) {
      let ty = canonical(t.v);
      let arr = false;
      if (this.peek()?.v === '[') {
        this.skipBrackets();
        arr = true;
      }
      const a = this.args();
      if (arr) {
        for (const x of a) this.fit(ty, x);
        ty = `${ty}[]`;
      } else {
        const fields = this.structs.get(ty);
        if (fields) a.forEach((x, i) => this.fit(fields[i]?.[1] ?? '?', x));
        else this.unify(ty, a);
      }
      return { s, e: this.pos - 1, ty, isConst: a.every((x) => x.isConst) };
    }
    if (this.peek()?.v === '(') {
      const a = this.args();
      return { s, e: this.pos - 1, ...this.call(t.v, a) };
    }
    const sym = this.lookup(t.v);
    return { s, e: s, ty: sym?.ty ?? '?', isConst: sym?.isConst ?? false };
  }

  private call(name: string, a: Node[]): { ty: Ty; isConst: boolean } {
    const user = this.funcs.get(name);
    if (user) {
      const o = this.pick(user, a);
      if (!o) return { ty: '?', isConst: false };
      o.params.forEach((p, i) => {
        if (!p.out && a[i]) this.fit(p.ty, a[i] as Node);
      });
      return { ty: o.ret, isConst: false };
    }
    const allConst = a.every((x) => x.isConst);
    const texIdx = TEX_FLOAT_ARGS[name];
    if (texIdx || TEX_FUNCS.has(name) || name === 'textureSize') {
      for (const i of texIdx ?? []) {
        const x = a[i];
        if (x && (baseOf(x.ty) === 'i' || baseOf(x.ty) === 'u') && dimOf(x.ty) === 1) this.convert(x, 'f');
      }
      const sampler = a[0]?.ty ?? '?';
      if (name === 'textureSize') return { ty: /3D|Array/.test(sampler) ? 'ivec3' : 'ivec2', isConst: false };
      if (sampler.includes('Shadow') && !name.startsWith('texelFetch')) return { ty: 'float', isConst: false };
      if (sampler.startsWith('isampler')) return { ty: 'ivec4', isConst: false };
      if (sampler.startsWith('usampler')) return { ty: 'uvec4', isConst: false };
      return { ty: sampler === '?' ? '?' : 'vec4', isConst: false };
    }
    if (GEN_FUNCS.has(name)) {
      const integral = INT_FUNCS.has(name);
      if (a.some((x) => baseOf(x.ty) === 'f') || (!integral && a.length > 0 && a.every((x) => baseOf(x.ty) === 'i' || baseOf(x.ty) === 'u'))) for (const x of a) if (baseOf(x.ty) === 'i' || baseOf(x.ty) === 'u') this.convert(x, 'f');
      if (a.some((x) => baseOf(x.ty) === 'u')) for (const x of a) if (baseOf(x.ty) === 'i') this.convert(x, 'u');
      const d0 = dimOf(a[0]?.ty ?? '?');
      switch (name) {
        case 'length':
        case 'distance':
        case 'dot':
          return { ty: 'float', isConst: allConst };
        case 'cross':
          return { ty: 'vec3', isConst: allConst };
        case 'step':
          return { ty: a[1]?.ty ?? '?', isConst: allConst };
        case 'smoothstep':
          return { ty: a[2]?.ty ?? '?', isConst: allConst };
        case 'isnan':
        case 'isinf':
        case 'lessThan':
        case 'lessThanEqual':
        case 'greaterThan':
        case 'greaterThanEqual':
        case 'equal':
        case 'notEqual':
          return { ty: d0 > 0 ? vecType('b', d0) : '?', isConst: allConst };
        default: {
          let ty: Ty = a[0]?.ty ?? '?';
          for (const x of a) if (x.ty !== '?' && dimOf(x.ty) > dimOf(ty)) ty = x.ty;
          return { ty, isConst: allConst };
        }
      }
    }
    const d = dimOf(a[0]?.ty ?? '?');
    switch (name) {
      case 'any':
      case 'all':
        return { ty: 'bool', isConst: allConst };
      case 'not':
        return { ty: a[0]?.ty ?? '?', isConst: allConst };
      case 'determinant':
        return { ty: 'float', isConst: allConst };
      case 'transpose': {
        const m = /^mat([234])x([234])$/.exec(a[0]?.ty ?? '');
        return { ty: m ? canonical(`mat${m[2]}x${m[1]}`) : (a[0]?.ty ?? '?'), isConst: allConst };
      }
      case 'inverse':
      case 'matrixCompMult':
        return { ty: a[0]?.ty ?? '?', isConst: allConst };
      case 'floatBitsToInt':
        return { ty: d > 0 ? vecType('i', d) : '?', isConst: allConst };
      case 'floatBitsToUint':
        return { ty: d > 0 ? vecType('u', d) : '?', isConst: allConst };
      case 'intBitsToFloat':
      case 'uintBitsToFloat':
        return { ty: d > 0 ? vecType('f', d) : '?', isConst: allConst };
      case 'packHalf2x16':
      case 'packUnorm2x16':
      case 'packSnorm2x16':
        return { ty: 'uint', isConst: allConst };
      case 'unpackHalf2x16':
      case 'unpackUnorm2x16':
      case 'unpackSnorm2x16':
        return { ty: 'vec2', isConst: allConst };
      default:
        return { ty: '?', isConst: false };
    }
  }

  private pick(list: Overload[], a: Node[]): Overload | undefined {
    const same = list.filter((o) => o.params.length === a.length);
    if (same.length <= 1) return same[0];
    const exact = same.find((o) => o.params.every((p, i) => p.ty === a[i]?.ty));
    if (exact) return exact;
    return same.find((o) =>
      o.params.every((p, i) => {
        const x = a[i]?.ty ?? '?';
        if (x === '?' || x === p.ty) return true;
        const pb = baseOf(p.ty);
        const xb = baseOf(x);
        return dimOf(x) === dimOf(p.ty) && dimOf(x) > 0 && ((pb === 'f' && (xb === 'i' || xb === 'u')) || (pb === 'u' && xb === 'i'));
      }),
    );
  }
}

const BIN_PREC: Record<string, number> = {
  '||': 1,
  '^^': 2,
  '&&': 3,
  '|': 4,
  '^': 5,
  '&': 6,
  '==': 7,
  '!=': 7,
  '<': 8,
  '>': 8,
  '<=': 8,
  '>=': 8,
  '<<': 9,
  '>>': 9,
  '+': 10,
  '-': 10,
  '*': 11,
  '/': 11,
  '%': 11,
};

function addImplicitConversions(src: string): string {
  const toks = tokenize(src, true);
  const sigIdx: number[] = [];
  toks.forEach((t, i) => {
    if (significant(t)) sigIdx.push(i);
  });
  const sig = sigIdx.map((i) => toks[i] as Tok);
  const typer = new Typer(sig);
  typer.run();
  if (typer.edits.length === 0) return src;
  const pre = new Map<number, string[]>();
  const suf = new Map<number, string[]>();
  const rep = new Map<number, string>();
  for (const e of typer.edits) {
    if (e.kind === 'rep') rep.set(e.at, e.text);
    else if (e.kind === 'pre') {
      const l = pre.get(e.at) ?? [];
      l.unshift(e.text);
      pre.set(e.at, l);
    } else {
      const l = suf.get(e.at) ?? [];
      l.push(e.text);
      suf.set(e.at, l);
    }
  }
  let out = '';
  let si = 0;
  for (let ti = 0; ti < toks.length; ti++) {
    const t = toks[ti] as Tok;
    if (sigIdx[si] === ti) {
      out += (pre.get(si) ?? []).join('') + (rep.get(si) ?? t.v) + (suf.get(si) ?? []).join('');
      si++;
    } else out += t.v;
  }
  return out;
}
