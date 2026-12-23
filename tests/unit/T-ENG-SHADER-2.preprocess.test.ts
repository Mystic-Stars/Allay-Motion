// 光影包 GLSL 预处理（packages/engine/src/shaders/preprocess.ts）：#include、宏、条件编译、选项改写、上限与诊断。
// 夹具都是这里现写的原创片段，不含任何第三方光影包的内容。
import { describe, expect, it } from 'vitest';
import {
  applyOptions,
  GlslError,
  preprocess,
  RENDER_STAGES,
  standardMacros,
  unsupported,
  unsupportedReasons,
} from '../../packages/engine/src/shaders/preprocess';

const code = (s: string): string =>
  s
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .join('\n');

const errorCode = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof GlslError) return e.code;
    throw e;
  }
  return undefined;
};

describe('T-ENG-SHADER-2 预处理', () => {
  it('include：根路径、相对路径和 ..，每个文件按出现位置展开', () => {
    const files = {
      'world0/gbuffers_terrain.fsh': '#version 120\n#include "/lib/a.glsl"\n#include "../lib/b.glsl"\nvoid main() {}',
      'lib/a.glsl': 'float a() { return 1.0; }\n#include "sub/c.glsl"',
      'lib/sub/c.glsl': 'float c() { return 3.0; }',
      'lib/b.glsl': 'float b() { return 2.0; }',
    };
    const out = preprocess(files, 'world0/gbuffers_terrain.fsh', {}, 12001);
    expect(out.split('\n')[0]).toBe('#version 120');
    expect(code(out)).toBe(['float a() { return 1.0; }', 'float c() { return 3.0; }', 'float b() { return 2.0; }', 'void main() {}'].join('\n'));
  });

  it('include 的诊断：缺文件、越出 shaders/、无限递归、include 炸弹', () => {
    expect(errorCode(() => preprocess({ 'a.fsh': '#include "/lib/none.glsl"' }, 'a.fsh', {}, 12001))).toBe('include-missing');
    expect(errorCode(() => preprocess({ 'a.fsh': '#include "../../etc/passwd"' }, 'a.fsh', {}, 12001))).toBe('include-escape');
    expect(errorCode(() => preprocess({ 'a.fsh': '#include "a.fsh"' }, 'a.fsh', {}, 12001))).toBe('include-depth');
    // 每层把下一层包含 8 次，展开后远超上限
    const bomb: Record<string, string> = { 'l0.glsl': 'x'.repeat(4096) };
    for (let i = 1; i <= 7; i++) bomb[`l${i}.glsl`] = Array.from({ length: 8 }, () => `#include "l${i - 1}.glsl"`).join('\n');
    bomb['main.fsh'] = '#include "l7.glsl"';
    expect(errorCode(() => preprocess(bomb, 'main.fsh', {}, 12001))).toBe('too-large');
  });

  it('宏：对象式、函数式、嵌套、## 拼接、自引用不无限展开', () => {
    const src = [
      '#version 330 compatibility',
      '#define SCALE 2.0',
      '#define MUL(a, b) ((a) * (b))',
      '#define TWICE(x) MUL(x, SCALE)',
      '#define CAT(a, b) a ## b',
      '#define SELF SELF + 1',
      'float v = TWICE(3.0);',
      'float CAT(col, or) = 1.0;',
      'int s = SELF;',
      'float m = MUL(',
      '  1.0, 2.0);',
    ].join('\n');
    const out = code(preprocess({ 'p.fsh': src }, 'p.fsh', {}, 12001));
    expect(out).toContain('float v = ((3.0) * (2.0));');
    expect(out).toContain('float color = 1.0;');
    expect(out).toContain('int s = SELF + 1;');
    expect(out).toContain('float m = ((1.0) * (2.0));');
    expect(out).not.toMatch(/#define/);
  });

  it('宏炸弹被拦下', () => {
    const lines = ['#define A0 x x'];
    for (let i = 1; i < 30; i++) lines.push(`#define A${i} A${i - 1} A${i - 1}`);
    lines.push('float y = A29;');
    expect(errorCode(() => preprocess({ 'p.fsh': lines.join('\n') }, 'p.fsh', {}, 12001))).toMatch(/macro-limit|too-large/);
  });

  it('条件编译：#if / #elif / #else、defined()、MC_VERSION、IS_IRIS、__VERSION__、嵌套', () => {
    const src = [
      '#version 150',
      '#if MC_VERSION >= 12000 && defined(IS_IRIS)',
      'int a = 1;',
      '#elif 1',
      'int a = 2;',
      '#else',
      'int a = 3;',
      '#endif',
      '#if __VERSION__ < 130',
      'int old = 1;',
      '#endif',
      '#ifndef MC_GL_VENDOR_NVIDIA',
      '  #ifdef MC_OS_WINDOWS',
      'int os = 1;',
      '  #endif',
      '#endif',
      '#if MC_RENDER_QUALITY > 0.5 ? (7 / 2 == 3) : 0',
      'int q = 1;',
      '#endif',
      '#if 0',
      '#error not here',
      '#include "/nope.glsl"',
      '#endif',
    ].join('\n');
    expect(code(preprocess({ 'p.vsh': src }, 'p.vsh', {}, 12001))).toBe('int a = 1;\nint os = 1;\nint q = 1;');
    expect(code(preprocess({ 'p.vsh': src }, 'p.vsh', {}, 11904))).toBe('int a = 2;\nint os = 1;\nint q = 1;');
  });

  it('条件不配对、表达式写坏照加载器放过；#error 给出诊断', () => {
    const run = (files: Record<string, string>) => code(preprocess(files, 'p.fsh', {}, 12001));
    expect(run({ 'p.fsh': '#if 1\nint a;' })).toBe('int a;');
    expect(run({ 'p.fsh': '#endif\nint a;\n#else' })).toBe('int a;');
    // include 是文本拼接，可以替外层闭合条件
    expect(run({ 'p.fsh': '#if 0\n#include "e.glsl"\nint b;', 'e.glsl': '#endif' })).toBe('');
    expect(run({ 'p.fsh': '#if 1\n#include "e.glsl"\nint b;', 'e.glsl': 'int a;\n#else' })).toBe('int a;');
    // 空宏和少写的括号按 0 继续
    expect(run({ 'p.fsh': '#define EMPTY\n#if EMPTY == 1\nint a;\n#else\nint b;\n#endif' })).toBe('int b;');
    expect(run({ 'p.fsh': '#if (1 == 2\nint a;\n#endif\nint b;' })).toBe('int b;');
    expect(errorCode(() => preprocess({ 'p.fsh': '#error unsupported setting' }, 'p.fsh', {}, 12001))).toBe('error-directive');
  });

  it('光影选项写回源码：布尔开关、数值、const', () => {
    const src = [
      '#define BLOOM // 泛光',
      '//#define GODRAYS',
      '#define SHADOW_QUALITY 2 // [1 2 3]',
      'const int shadowMapResolution = 2048; // [1024 2048 4096]',
      '#ifdef BLOOM',
      'int bloom = 1;',
      '#endif',
      '#ifdef GODRAYS',
      'int rays = SHADOW_QUALITY;',
      '#endif',
    ].join('\n');
    const opts = { BLOOM: 'false', GODRAYS: 'true', SHADOW_QUALITY: '3', shadowMapResolution: '4096' };
    const rewritten = applyOptions(src, opts);
    expect(rewritten).toContain('//#define BLOOM');
    expect(rewritten).toMatch(/^#define GODRAYS/m);
    expect(rewritten).toContain('#define SHADOW_QUALITY 3 // [1 2 3]');
    expect(rewritten).toContain('const int shadowMapResolution = 4096; // [1024 2048 4096]');
    const out = code(preprocess({ 'p.fsh': src }, 'p.fsh', opts, 12001));
    expect(out).toContain('int rays = 3;');
    expect(out).not.toContain('bloom');
    // 没给的选项保持源码里的默认值
    expect(code(preprocess({ 'p.fsh': src }, 'p.fsh', {}, 12001))).toContain('int bloom = 1;');
  });

  it('DRAWBUFFERS 指令注释和块注释里的 const 只保留生效分支里的', () => {
    const src = [
      '/*',
      'const int colortex0Format = RGBA16F;',
      '*/',
      '#ifdef IS_IRIS',
      '/* RENDERTARGETS: 0,3 */',
      '#else',
      '/* DRAWBUFFERS:0 */',
      '#endif',
      'void main() {}',
    ].join('\n');
    const out = preprocess({ 'composite.fsh': src }, 'composite.fsh', {}, 12001);
    expect(out).toContain('const int colortex0Format = RGBA16F;');
    expect(out).toContain('/* RENDERTARGETS: 0,3 */');
    expect(out).not.toContain('DRAWBUFFERS');
  });

  it('块注释里的 # 不是指令；指令后面的块注释一起丢掉', () => {
    const src = ['/*', '#define HIDDEN', '*/', '#ifdef HIDDEN /* 说明', '跨行 */', 'int bad;', '#endif', 'int ok;'].join('\n');
    expect(code(preprocess({ 'p.fsh': src }, 'p.fsh', {}, 12001))).toBe('/*\n#define HIDDEN\n*/\nint ok;');
  });

  it('#version 和 #extension 提到开头，其余指令不留下', () => {
    const src = '// 开头的注释\n#version 330 core\n#extension GL_ARB_shader_texture_lod : enable\n#pragma optimize(on)\n#line 10\nvoid main() {}';
    const out = preprocess({ 'p.fsh': src }, 'p.fsh', {}, 12001);
    expect(out.split('\n').slice(0, 2)).toEqual(['#version 330 core', '#extension GL_ARB_shader_texture_lod : enable']);
    expect(out).not.toMatch(/#pragma|#line/);
    expect(preprocess({ 'p.fsh': 'void main() {}' }, 'p.fsh', {}, 12001).split('\n')[0]).toBe('#version 120');
  });

  it('expandMacros: false 只求值条件（给 shaders.properties 用）', () => {
    const props = ['#ifdef BLOOM', 'program.composite1.enabled=BLOOM', '#endif', 'sliders=BLOOM SHADOW_QUALITY'].join('\n');
    const out = preprocess({ 'shaders.properties': props }, 'shaders.properties', {}, 12001, {
      expandMacros: false,
      extraDefines: { BLOOM: '' },
    });
    expect(code(out)).toBe('program.composite1.enabled=BLOOM\nsliders=BLOOM SHADOW_QUALITY');
  });

  it('子帧不跨帧累积，关闭 TAA 和相机抖动，保留非时间抗锯齿与帧号', () => {
    const files = {
      'lib/quality.glsl': `#define TAA
#define USE_TAA 1
#define TEMPORAL_AA true
#define TAA_JITTER vec2(frameCounter, -1)
#define TAA_JITTER_STRENGTH 0.5
#define FXAA`,
      'main.vsh': `#include "/lib/quality.glsl"
#ifdef TAA
#error temporal
#endif
#if defined(USE_TAA) || USE_TAA || TEMPORAL_AA || TAA_JITTER || defined TAA_JITTER || defined(ENABLE_TAA)
#error jitter
#endif
#ifdef FXAA
const bool TAA_ENABLED = true;
float scale = TAA_JITTER_STRENGTH;
vec2 offset = TAA_JITTER;
int frame = frameCounter;
#endif`,
    };
    const out = preprocess(files, 'main.vsh', { TAA: 'true', TAA_ENABLED: 'true' }, 12001, { extraDefines: { ENABLE_TAA: '1' } });
    expect(code(out)).toBe('const bool TAA_ENABLED = false;\nfloat scale = 0.0;\nvec2 offset = vec2(0);\nint frame = frameCounter;');
  });

  it('标准宏与渲染阶段编号', () => {
    const m = standardMacros(12001);
    expect(m.MC_VERSION).toBe('12001');
    expect(m.MC_RENDER_STAGE_TERRAIN_SOLID).toBe(String(RENDER_STAGES.indexOf('TERRAIN_SOLID')));
    expect(Object.keys(m).some((k) => k.startsWith('IRIS_FEATURE_'))).toBe(false);
    const out = preprocess({ 'p.fsh': 'int s = MC_RENDER_STAGE_ENTITIES;' }, 'p.fsh', {}, 12001);
    expect(code(out)).toBe(`int s = ${RENDER_STAGES.indexOf('ENTITIES')};`);
  });

  it('不支援的光影包：compute、几何、细分着色器给出原因，普通包是 undefined', () => {
    const ok = { 'gbuffers_terrain.vsh': '', 'gbuffers_terrain.fsh': '', 'shaders.properties': '' };
    expect(unsupported(ok)).toBeUndefined();
    const bad = { ...ok, 'world0/composite.csh': '', 'setup.csh': '', 'shadow.gsh': '', 'gbuffers_terrain.tes': '' };
    expect(unsupportedReasons(bad)).toEqual([
      { kind: 'compute', files: ['setup.csh', 'world0/composite.csh'] },
      { kind: 'geometry', files: ['shadow.gsh'] },
      { kind: 'tessellation', files: ['gbuffers_terrain.tes'] },
    ]);
    const text = unsupported(bad) ?? '';
    expect(text).toContain('计算着色器');
    expect(text).toContain('几何着色器');
    expect(text).toContain('shadow.gsh');
  });
});
