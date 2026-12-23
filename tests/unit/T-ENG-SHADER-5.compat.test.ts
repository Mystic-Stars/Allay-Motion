// 真包里遇到过的写法，每类一个自制的最小例子。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matchVaryings, retypeVaryings, translate, uniformDefaults } from '../../packages/engine/src/shaders/glsl';
import { preprocess } from '../../packages/engine/src/shaders/preprocess';
import { parseDirectives } from '../../packages/engine/src/shaders/properties';
import { compileExpression } from '../../packages/engine/src/shaders/expression';
import { prepare } from '../../packages/engine/src/shaders/programs';
import { packView, skyAt, unitsPerBlock } from '../../packages/engine/src/shaders/frame';
import { shaderFixture } from '../fixtures/shader-pack';
import type { SetupContext } from '../../packages/template-sdk/src';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const flat = (s: string) => s.replace(/\s+/g, ' ');
const V = '#version 120\nvarying vec2 uvs;\nvoid main(){ uvs = gl_MultiTexCoord0.xy; gl_Position = ftransform(); }';

describe('T-ENG-SHADER-5 真包写法：转译', () => {
  it('全局变量的初始值用到 uniform 或函数时挪进 main，纯常量留在原处', () => {
    const out = flat(translate('#version 120\nuniform float time;\nfloat a = time * 2.0, k = 1.0;\nvec3 b = normalize(vec3(a));\nvoid main(){ gl_FragColor = vec4(b, k); }', 'fragment', true));
    expect(out).toMatch(/void am_init\(\) ?\{[^}]*a = time \* 2\.0;[^}]*b = normalize/);
    expect(out).toContain('k = 1.0');
    expect(out).not.toMatch(/float a = time/);
    expect(out).toMatch(/am_init\(\);.*am_main\(\);/);
  });
  it('uniform 的默认值去掉后单独给出', () => {
    const src = '#version 330\nuniform float gain = 1.5;\nuniform vec3 tone = vec3(1.0, 0.5, 0.25);\nout vec4 c;\nvoid main(){ c = vec4(tone * gain, 1.0); }';
    expect(translate(src, 'fragment', true)).not.toMatch(/uniform [^;]*=/);
    expect(uniformDefaults(src)).toEqual({ gain: [1.5], tone: [1, 0.5, 0.25] });
  });
  it('uniform 的默认值可以是常量表达式，算不了的报出来，不悄悄变成 0', () => {
    const notes: string[] = [];
    const src = `#version 330
const float HALF = 1.0 / 2.0;
const int N = 7;
uniform float gain = HALF * 3.0, lift = -(0.25);
uniform vec3 tone = vec3(1.0 / 4.0, HALF, max(0.1, 0.2));
uniform uvec2 size = uvec2(4u, 8u);
uniform bool on = true;
uniform mat2 turn = mat2(1.0, 2.0, 3.0, 4.0);
uniform float half7 = N / 2;
uniform float later = time * 2.0;
uniform float list[2] = float[](1.0, 2.0);
void main(){ float local = 1.0; }`;
    expect(uniformDefaults(src, (m) => notes.push(m))).toEqual({ gain: [1.5], lift: [-0.25], tone: [0.25, 0.5, 0.2], size: [4, 8], on: [1], turn: [1, 2, 3, 4] });
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatch(/half7.*integer division/);
    expect(notes[1]).toMatch(/later.*time/);
    expect(notes[2]).toMatch(/list/);
  });
  it('整数进浮点内建函数、有符号与无符号混用时补转换', () => {
    const out = flat(translate('#version 330\nout vec4 c;\nuniform uint u;\nvoid main(){ float p = pow(2, 8); uint m = max(u, 1); c = vec4(p, float(m), 0.0, 1.0); }', 'fragment', true));
    expect(out).not.toContain('pow(2, 8)');
    expect(out).not.toContain('max(u, 1)');
  });
  it('片元读了、顶点没写的 varying 补上声明', () => {
    const vertex = 'out vec2 a;\nvoid main(){ a = vec2(0.0); gl_Position = vec4(0.0); }';
    const fragment = 'in vec2 a;\nin vec3 missing;\nout vec4 c;\nvoid main(){ c = vec4(missing, a.x); }';
    expect(matchVaryings(vertex, fragment)).toMatch(/out vec3 missing;/);
  });
});

describe('T-ENG-SHADER-5 真包写法：更多 GLSL 差异', () => {
  const body = (code: string, version = '#version 330') => flat(translate(`${version}\nout vec4 c;\n${code}`, 'fragment', true));
  it('switch 的条件和 case 统一成 int', () => {
    const out = body('uniform float id;\nvoid main(){ switch(uint(id)) { case 10021: c = vec4(1.0); break; default: c = vec4(0.0); } }');
    expect(out).toContain('switch(int(uint(id)))');
    expect(out).toContain('case int(10021):');
  });
  it('case 以 discard 收尾时补 break，条件里的 discard 不动', () => {
    const out = body('uniform int id;\nvoid main(){ switch(id) { case 1: if (c.a > 0.5) discard; case 2: { c = vec4(1.0); discard; } default: discard; } }');
    expect(out).toMatch(/> 0\.5\) discard; case/);
    expect(out).toMatch(/if \(gl_FragCoord\.x > -1\.0\) discard; break; ?\} default: if \(gl_FragCoord\.x > -1\.0\) discard; break; ?\}/);
  });
  it('向量构造里混用整数和浮点时统一类型', () => {
    const out = body('uniform vec2 f;\nuniform int n;\nvoid main(){ ivec2 a = n > 0 ? ivec2(sign(f.x), 0) : ivec2(0, sign(f.y)); vec3 b = vec3(f, 1); c = vec4(b, float(a.x)); }');
    expect(out).toContain('ivec2(int(sign(f.x)), 0) : ivec2(0, int(sign(f.y)))');
    expect(out).toContain('vec3(f, 1.0)');
  });
  it('非方阵乘向量按行数定类型，不再把另一边截短', () => {
    const out = body('uniform mat2x3 m;\nuniform float f;\nvoid main(){ vec3 a = vec3(2.0) * (m * vec2(f)) * vec3(f); c = vec4(a, 1.0); }');
    expect(out).toContain('vec3(2.0) * (m * vec2(f)) * vec3(f)');
  });
  it('ES 没有的位操作和带偏移的 textureGather 补上', () => {
    const out = body('uniform sampler2D s;\nuniform sampler2DShadow z;\nvoid main(){ uint b = bitfieldInsert(0u, 3u, 8, 8); ivec2 o[4] = ivec2[4](ivec2(0), ivec2(1), ivec2(2), ivec2(3)); c = textureGatherOffsets(s, vec2(0.5), o) + textureGather(z, vec2(0.5), 0.5) + float(bitfieldExtract(b, 8, 8)); }');
    for (const name of ['uint am_bitfieldInsert(', 'uint am_bitfieldExtract(', 'vec4 am_textureGatherOffsets(', 'vec4 am_textureGather(sampler2DShadow']) expect(out).toContain(name);
  });
  it('函数后面多写的分号去掉；旧版本里的 uvec3、layout、texture() 按关键字和函数处理', () => {
    expect(body('float f() { return 1.0; };\nvoid main(){ c = vec4(f()); }')).not.toMatch(/\} ?;/);
    const old = flat(translate('#version 120\nlayout(location = 0) out vec4 c;\nuniform sampler2D s;\nvoid main(){ uvec3 v = uvec3(1); c = texture(s, vec2(0.5)) + float(v.x); }', 'fragment', true));
    expect(old).toContain('uvec3 v = uvec3(1)');
    expect(old).toContain('layout(location = 0) out vec4 c');
    expect(old).toContain('texture(s, vec2(0.5))');
  });
  it('两个阶段的 varying 分量数不同时以片元为准', () => {
    const vertex = 'out vec4 tone;\nvoid main() {\n tone = vec4(1.0);\n}\n';
    const fragment = 'in vec3 tone;\nout vec4 c;\nvoid main(){ c = vec4(tone, 1.0); }';
    const linked = matchVaryings(vertex, fragment);
    expect(linked).toContain('out vec3 am_t_tone;');
    expect(flat(linked)).toMatch(/am_t_tone = tone\.xyz; \}/);
    expect(retypeVaryings(linked, fragment)).toBe('in vec3 am_t_tone;\nout vec4 c;\nvoid main(){ c = vec4(am_t_tone, 1.0); }');
  });
});

describe('T-ENG-SHADER-5 真包写法：预处理', () => {
  const run = (code: string, options = {}) => flat(preprocess({ 'a.fsh': code }, 'a.fsh', options, 12101));
  it('选项只改带可选值列表的那一行，预设里重新定义的同名值保留', () => {
    const code = '#define STYLE -1 // [-1 1 2]\n#if STYLE == -1\n#undef STYLE\n#define STYLE 2\n#endif\nint s = STYLE;';
    expect(run(code, { STYLE: '-1' })).toContain('int s = 2;');
    expect(run(code, { STYLE: '1' })).toContain('int s = 1;');
  });
  it('#if 里多余的记号、只有名字的宏、属性函数不报错', () => {
    expect(run('#define A 3\n#if A = 200\nint x;\n#endif')).toContain('int x;');
    expect(run('#if defined IS_IRIS && IS_IRIS\nint x;\n#else\nint y;\n#endif')).toContain('int y;');
    expect(run('#if in(biome, BIOME_PLAINS)\nint x;\n#else\nint y;\n#endif')).toContain('int y;');
  });
  it('注释结尾的几个反斜杠只接一行', () => {
    const out = translate(preprocess({ 'a.fsh': '#version 330\nout vec4 c;\nvoid main(){\n// --- \\\\\\\n\nfloat n = 1.0;\nc = vec4(n); }' }, 'a.fsh', {}, 12101), 'fragment', true);
    expect(out).toContain('float n = 1.0;');
  });
});

describe('T-ENG-SHADER-5 真包写法：设置和表达式', () => {
  it('写在块注释里的缓冲格式和开关有效，行注释里的无效', () => {
    const { constants } = parseDirectives('/*\nconst int colortex2Format = RGBA16;\nconst bool colortex2Clear = false;\n// const int colortex3Format = R8;\n*/\nvoid main(){}');
    expect(constants).toEqual({ colortex2Format: 'RGBA16', colortex2Clear: 'false' });
  });
  it('矩阵按“列.行”取元素', () => {
    const m = Array.from({ length: 16 }, (_, i) => i);
    expect(compileExpression('gbufferProjection.1.1 + gbufferProjection.3.2').evaluate({ gbufferProjection: m })).toBe(5 + 14);
  });
  it('有历史缓冲才需要预热；引擎不画的几何程序不翻译', () => {
    const { data } = shaderFixture();
    expect(prepare(data, {}).history).toBe(false);
    data.files['composite.fsh'] = '#version 120\n/*\nconst bool colortex5Clear = false;\n*/\n/* DRAWBUFFERS:05 */\nuniform sampler2D colortex5;\nvarying vec2 coord;\nvoid main(){ gl_FragData[0] = gl_FragData[1] = mix(texture2D(colortex5, coord), vec4(1.0), 0.5); }';
    Object.assign(data.files, { 'gbuffers_line.vsh': V, 'gbuffers_line.fsh': '#version 120\nvoid main(){ not glsl }' });
    const pack = prepare(data, {});
    expect(pack.history).toBe(true);
    expect(pack.programs.has('gbuffers_line')).toBe(false);
  });
});

describe('T-ENG-SHADER-6 相机和天空换成游戏的约定', () => {
  const block = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  block.scale.setScalar(90);
  block.position.set(300, -120, 40);
  block.updateMatrixWorld(true);
  const draws = [{ mesh: block, info: { layer: 'terrain' as const } }];
  const cameras = {
    ortho: new THREE.OrthographicCamera(-960, 960, 540, -540, 19, 30720),
    perspective: new THREE.PerspectiveCamera(40, 16 / 9, 20, 20000),
  };
  it.each(['ortho', 'perspective'] as const)('%s：屏幕位置和 Three 一致，深度落在世界物体的范围', (kind) => {
    const camera = cameras[kind];
    camera.position.set(700, 500, 1300);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const view = packView(camera, draws);
    expect(unitsPerBlock(draws)).toBeCloseTo(90);
    for (const p of [[0, 0, 0], [45, 45, 45], [-400, 200, -300]] as const) {
      const expected = new THREE.Vector3(...p).project(camera);
      const eye = new THREE.Vector3(...p).multiplyScalar(view.scale).applyMatrix4(view.view);
      if (view.warp) { eye.x *= -eye.z * view.warp; eye.y *= -eye.z * view.warp; }
      const got = eye.clone().applyMatrix4(view.projection);
      expect(got.x).toBeCloseTo(expected.x, 4);
      expect(got.y).toBeCloseTo(expected.y, 4);
      expect(got.z * 0.5 + 0.5).toBeGreaterThan(0.56);
      expect(got.z).toBeLessThan(1);
    }
  });
  it('太阳沿阴影矩阵的 z 轴照下来，只由时间决定', () => {
    const view = packView(cameras.perspective, draws);
    const settings = { worldTime: { start: 9000, speed: 20 } };
    const a = skyAt(1, view, settings, -30, 128), b = skyAt(1, view, settings, -30, 128);
    const sun = a.values.sunPosition.clone().applyMatrix4(view.rotation.clone().transpose()).transformDirection(a.shadowView);
    expect(sun.x).toBeCloseTo(0, 3);
    expect(sun.y).toBeCloseTo(0, 3);
    expect(Math.abs(sun.z)).toBeCloseTo(1, 3);
    expect(b.values.worldTime).toBe(9020);
    expect(a.shadowView.elements).toEqual(b.shadowView.elements);
  });
});
