// 光影包 GLSL 转译（packages/engine/src/shaders/glsl.ts）：桌面 GLSL → WebGL2 GLSL ES 3.00。
// Node 里没有 GL 编译器，这里只做结构上的断言；真机编译由引擎测试覆盖。夹具都是现写的原创片段。
import { describe, expect, it } from 'vitest';
import { GlslError } from '../../packages/engine/src/shaders/preprocess';
import { translate } from '../../packages/engine/src/shaders/glsl';

const flat = (s: string): string => s.replace(/\s+/g, ' ');

const errorCode = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof GlslError) return e.code;
    throw e;
  }
  return undefined;
};

const VSH_120 = `#version 120
attribute vec4 mc_Entity;
attribute vec2 mc_midTexCoord;
varying vec2 texcoord;
varying vec2 lmcoord;
varying vec3 normal;
varying float id;
void main() {
  texcoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;
  lmcoord = (gl_TextureMatrix[1] * gl_MultiTexCoord1).xy;
  normal = normalize(gl_NormalMatrix * gl_Normal);
  id = mc_Entity.x + mc_midTexCoord.x;
  gl_FrontColor = gl_Color;
  gl_Position = ftransform();
}`;

const FSH_120 = `#version 120
uniform sampler2D texture;
uniform sampler2D lightmap;
uniform sampler2DShadow shadow;
varying vec2 texcoord;
varying vec2 lmcoord;
varying vec3 normal;
/* DRAWBUFFERS:02 */
void main() {
  vec4 c = texture2D(texture, texcoord) * texture2D(lightmap, lmcoord) * gl_Color;
  float s = shadow2D(shadow, vec3(texcoord, 0.5)).r;
  float p = pow(c.r, 2);
  float k = 1;
  k += 2;
  gl_FragData[0] = c * s * p * k;
  gl_FragData[1] = vec4(normal * 0.5 + 0.5, 1);
}`;

describe('T-ENG-SHADER-3 GLSL 转译', () => {
  it('顶点 #version 120：attribute / varying、内建矩阵和 attribute、ftransform、实例化', () => {
    const out = translate(VSH_120, 'vertex', false);
    const f = flat(out);
    expect(out).not.toMatch(/#version|\battribute\b|\bvarying\b|\bgl_(MultiTexCoord|Normal|Color|TextureMatrix|NormalMatrix|FrontColor)\b|ftransform/);
    expect(out).toContain('precision highp float;');
    expect(out).toContain('precision highp int;');
    // MC attribute 换成引擎 attribute 推出的全局变量，类型照声明
    expect(out).toContain('in vec4 mc_Entity;');
    expect(out).toContain('in vec4 mc_midTexCoord;');
    expect(f).toContain('am_a_mc_midTexCoord = vec2((mc_midTexCoord).xy);');
    expect(out).toContain('in vec3 position;');
    expect(out).toContain('in vec2 uv;');
    expect(out).toContain('in vec2 amLight;');
    expect(out).toContain('in vec4 amColor;');
    // 用户的 varying normal 和 Three 的 normal attribute 不冲突
    expect(out).toContain('out vec3 am_u_normal;');
    expect(out).toContain('in vec3 normal;');
    // 矩阵是 main 包装里赋值的全局变量；实例化时乘 instanceMatrix
    expect(out).toContain('#ifdef AM_INSTANCED');
    expect(out).toContain('in mat4 instanceMatrix;');
    expect(out).toContain('#define AM_MODEL_VIEW (modelViewMatrix * instanceMatrix)');
    expect(f).toContain('gl_Position = (am_ProjectionMatrix * (AM_MODEL_VIEW * vec4(am_position(), 1.0)));');
    // 顶点和法线先换到以镜头为原点的世界方向，矩阵只剩镜头
    expect(f).toContain('am_NormalMatrix = mat3(amCamera);');
    expect(f).toContain('am_u_normal = normalize(am_NormalMatrix * (transpose(mat3(amCamera)) * normalize(AM_NORMAL_MATRIX * normal)));');
    expect(out).toContain('const mat4 am_TextureMatrix[8]');
    expect(out).toContain('out vec4 am_FrontColor;');
    expect(f).toMatch(/void am_main\(\)/);
    expect(f).toMatch(/void main\(\) \{.*am_main\(\); \}/);
    expect(out.match(/\bvoid main\(/g)).toHaveLength(1);
  });

  it('片元 #version 120：texture2D / shadow2D、gl_FragData 的 location、隐式 int → float、texture 改名', () => {
    const out = translate(FSH_120, 'fragment', false);
    const f = flat(out);
    expect(out).not.toMatch(/texture2D|gl_FragData|gl_Color|\bvarying\b|[^_]shadow2D\(/);
    expect(out).toContain('layout(location = 0) out vec4 am_FragData0;');
    expect(out).toContain('layout(location = 1) out vec4 am_FragData1;');
    expect(out).toContain('uniform sampler2D am_texture;');
    expect(f).toContain('texture(am_texture, texcoord)');
    expect(f).toContain('am_shadow2D(shadow, vec3(texcoord, 0.5))');
    expect(out).toContain('vec4 am_shadow2D(sampler2DShadow s, vec3 c)');
    expect(out).toContain('in vec4 am_FrontColor;');
    expect(out).toContain('in vec3 am_u_normal;');
    // 桌面允许的隐式转换
    expect(f).toContain('pow(c.r, 2.0)');
    expect(f).toContain('float k = 1.0;');
    expect(f).toContain('k += 2.0;');
    expect(f).toContain('vec4(am_u_normal * 0.5 + 0.5, 1.0)');
    // DRAWBUFFERS 注释不必留在转译结果里（由调用方从预处理结果里读）
    expect(out).not.toContain('DRAWBUFFERS');
  });

  it('全屏程序：矩阵是常量，不要几何 attribute，也没有实例化', () => {
    const out = translate(`#version 120\nvarying vec2 tc;\nvoid main() { gl_Position = ftransform(); tc = gl_MultiTexCoord0.xy; gl_FrontColor = gl_Color; }`, 'vertex', true);
    expect(out).toContain('in vec3 position;');
    expect(out).toContain('in vec2 uv;');
    expect(out).not.toMatch(/\bin vec[34] (amColor|normal)\b|amLight|instanceMatrix|uniform mat4/);
    expect(flat(out)).toContain('am_ProjectionMatrix = mat4(2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, -2.0, 0.0, -1.0, -1.0, -1.0, 1.0);');
    expect(flat(out)).toContain('am_FrontColor = vec4(1.0);');
  });

  it('core profile：Iris 风格的 uniform 和 va* attribute、用户 out 的 location、cameraPosition 改名', () => {
    const vsh = `#version 330 core
in vec3 vaPosition;
in vec4 vaColor;
in vec2 vaUV0;
in ivec2 vaUV2;
in vec3 vaNormal;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 normalMatrix;
uniform vec3 chunkOffset;
uniform vec3 cameraPosition;
out vec2 tc;
out vec3 wp;
void main() {
  vec4 p = modelViewMatrix * vec4(vaPosition + chunkOffset, 1.0);
  tc = vaUV0 + vec2(vaUV2) / 256.0;
  wp = p.xyz + cameraPosition + normalMatrix * vaNormal * vaColor.a;
  gl_Position = projectionMatrix * p;
}`;
    const out = translate(vsh, 'vertex', false);
    const f = flat(out);
    expect(out).not.toMatch(/uniform mat[34] (modelViewMatrix|projectionMatrix|normalMatrix);.*\n.*uniform mat4 modelViewMatrix;/);
    expect(out.match(/uniform mat4 modelViewMatrix;/g)).toHaveLength(1);
    expect(f).toContain('am_ModelViewMatrix * vec4(am_a_vaPosition + chunkOffset, 1.0)');
    expect(f).toContain('am_a_vaPosition = vec3((vec4((inverse(amCamera) * AM_MODEL_VIEW * vec4(am_position(), 1.0)).xyz, 1.0)).xyz);');
    expect(f).toContain('am_ModelViewMatrix = amCamera;');
    expect(f).toContain('am_a_vaUV2 = ivec2((vec4(amLight, 0.0, 1.0)).xy);');
    expect(out).toContain('uniform vec3 chunkOffset;');
    expect(out).toContain('uniform vec3 am_cameraPosition;');
    expect(out).toMatch(/\bam_NormalMatrix \* am_a_vaNormal/);

    const fsh = `#version 330 core
in vec2 tc;
uniform sampler2D gtexture;
/* RENDERTARGETS: 0,2 */
out vec4 albedo;
layout(location = 1) out vec4 data;
void main() { albedo = texture(gtexture, tc); data = vec4(1.0); }`;
    const fo = translate(fsh, 'fragment', false);
    expect(fo).toContain('layout(location = 0) out vec4 albedo;');
    expect(fo).toContain('layout(location = 1) out vec4 data;');
    expect(fo).toContain('texture(gtexture, tc)');
  });

  it('多个输出不写 layout 时按声明顺序编号', () => {
    const out = translate('#version 150\nout vec4 a, b;\nout vec4 c;\nvoid main() { a = b = c = vec4(0.0); }', 'fragment', true);
    expect(out).toContain('layout(location = 0) out vec4 a;');
    expect(out).toContain('layout(location = 1) out vec4 b;');
    expect(out).toContain('layout(location = 2) out vec4 c;');
  });

  it('改名：ES 保留字、和内建函数同名的用户函数、旧函数名、双精度', () => {
    const src = `#version 120
float sample = 1.0;
float mix(float a, float b) { return a + b; }
vec4 f(sampler2D s, vec2 c) { return texture2DLod(s, c, 0) + texture2DGradARB(s, c, vec2(0.0), vec2(0.0)); }
void main() {
  double d = 2.0;
  dvec3 v = dvec3(d);
  float fl = 1.0lf;
  gl_FragColor = vec4(mix(sample, float(v.x) + fl)) + f(gtexture, vec2(0.0));
}
uniform sampler2D gtexture;`;
    const out = translate(src, 'fragment', true);
    const f = flat(out);
    expect(f).toContain('float am_r_sample = 1.0;');
    expect(f).toContain('float am_f_mix(float a, float b)');
    expect(f).toContain('am_f_mix(am_r_sample,');
    expect(f).toContain('textureLod(s, c, 0.0)');
    expect(f).toContain('textureGrad(s, c,');
    expect(f).toContain('float d = 2.0;');
    expect(f).toContain('vec3 v = vec3(d);');
    expect(f).toContain('float fl = 1.0;');
    expect(out).toContain('layout(location = 0) out vec4 am_FragData0;');
  });

  it('补 ES 3.00 没有的函数：fma、packUnorm4x8、textureGather', () => {
    const src = `#version 400
uniform sampler2D colortex0;
out vec4 o;
void main() {
  float a = fma(1.0, 2.0, 3.0);
  uint p = packUnorm4x8(vec4(a));
  o = textureGather(colortex0, vec2(0.5), 1) + unpackUnorm4x8(p);
}`;
    const out = translate(src, 'fragment', true);
    expect(out).toContain('float am_fma(float a, float b, float c)');
    expect(out).toContain('uint am_packUnorm4x8(vec4 v)');
    expect(out).toContain('vec4 am_textureGather(sampler2D s, vec2 uv, int c)');
    expect(flat(out)).toContain('am_textureGather(colortex0, vec2(0.5), 1)');
    expect(out).not.toMatch(/[^_]fma\(1/);
  });

  it('隐式转换：表达式、uint、函数参数、return、三元、局部 const', () => {
    const src = `#version 330
uniform int frameCounter;
float g(float x) { return x * 2; }
uint h() { return 3; }
out vec4 o;
void main() {
  int i = 2;
  float t = frameCounter * 0.5 + i;
  uint u = h() & 0xFF;
  float r = g(i) + g(1);
  float q = t > 1.0 ? 0 : 1.0;
  const float c = t * 2.0;
  vec3 v = vec3(1.0) * ivec3(1, 2, 3);
  o = vec4(t, r, q, c) + vec4(v, float(u));
}`;
    const f = flat(translate(src, 'fragment', true));
    expect(f).toContain('return x * 2.0;');
    expect(f).toContain('return 3u;');
    expect(f).toContain('float(frameCounter) * 0.5 + float(i)');
    expect(f).toContain('h() & 0xFFu');
    expect(f).toContain('g(float(i)) + g(1.0)');
    expect(f).toContain('t > 1.0 ? 0.0 : 1.0');
    expect(f).toMatch(/ float c = t \* 2\.0;/);
    expect(f).not.toContain('const float c');
    expect(f).toContain('vec3(1.0) * vec3(ivec3(1, 2, 3))');
  });

  it('gl_Fog 字段换成 uniform；gl_TexCoord 换成独立的 varying', () => {
    const vsh = '#version 120\nvoid main() { gl_TexCoord[0] = gl_MultiTexCoord0; gl_FogFragCoord = 1.0; gl_Position = ftransform(); }';
    const fsh = '#version 120\nvoid main() { float f = clamp((gl_Fog.end - gl_FogFragCoord) * gl_Fog.scale, 0.0, 1.0); gl_FragColor = mix(gl_Fog.color, gl_TexCoord[0], f); }';
    const vo = translate(vsh, 'vertex', false);
    expect(vo).toContain('out vec4 am_TexCoord0;');
    expect(vo).toContain('out float am_FogFragCoord;');
    const fo = translate(fsh, 'fragment', false);
    expect(fo).toContain('in vec4 am_TexCoord0;');
    expect(fo).toContain('in float am_FogFragCoord;');
    expect(fo).toContain('uniform vec4 am_FogColor;');
    expect(flat(fo)).toContain('(1.0 / (am_FogEnd - am_FogStart))');
    expect(fo).not.toMatch(/gl_Fog|gl_TexCoord/);
  });

  it('不支援的能力抛 unsupported', () => {
    const cases = [
      '#version 430\nlayout(rgba8) uniform image2D img;\nvoid main() { imageStore(img, ivec2(0), vec4(1.0)); }',
      '#version 430\nlayout(std430, binding = 0) buffer Data { float v[]; };\nvoid main() {}',
      '#version 430\nlayout(local_size_x = 8) in;\nvoid main() {}',
      '#version 120\nuniform sampler2DRect r;\nvoid main() {}',
      '#version 120\nvoid main() { gl_FragColor = gl_LightSource[0].diffuse; }',
      '#version 120\nvoid main() { int i = 1; gl_FragData[i] = vec4(1.0); }',
      '#version 150\nvoid main() { EmitVertex(); }',
    ];
    for (const src of cases) expect(errorCode(() => translate(src, 'fragment', true))).toBe('unsupported');
    expect(errorCode(() => translate('#version 120\nfloat f() { return 1.0; }', 'fragment', true))).toBe('syntax');
  });

  it('结构体字段和 Three 的名字重名时，声明处和访问处一起改', () => {
    const src = '#version 120\nstruct P { vec3 position; vec3 normal; };\nvoid main() { P p; p.position = vec3(0.0); p.normal = p.position; gl_FragColor = vec4(p.normal, 1.0); }';
    const f = flat(translate(src, 'fragment', true));
    expect(f).toContain('struct P { vec3 am_u_position; vec3 am_u_normal; };');
    expect(f).toContain('p.am_u_normal = p.am_u_position;');
  });
});
