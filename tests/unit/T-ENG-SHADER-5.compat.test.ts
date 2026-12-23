// 真包里遇到过的写法，每类一个自制的最小例子。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matchVaryings, retypeVaryings, translate, uniformDefaults } from '../../packages/engine/src/shaders/glsl';
import { preprocess } from '../../packages/engine/src/shaders/preprocess';
import { parseDirectives, scanOptions } from '../../packages/engine/src/shaders/properties';
import { desktopStage, linkVaryings } from '../../packages/engine/src/shaders/desktop';
import { flips } from '../../packages/engine/src/shaders/targets';
import { gameTexture } from '../../packages/engine/src/shaders/textures';
import { compileExpression } from '../../packages/engine/src/shaders/expression';
import { prepare, resolveLayer, resolveShadow } from '../../packages/engine/src/shaders/programs';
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
  it('阴影的视图矩阵只有旋转，近远平面由包决定', () => {
    const view = packView(cameras.perspective, draws);
    const a = skyAt(1, view, {}, 0, 128), b = skyAt(1, view, {}, 0, 128, [-400, 400]);
    expect(a.shadowView.elements.slice(12, 15)).toEqual([0, 0, 0]);
    expect(new THREE.Vector3(0, 0, -400).applyMatrix4(b.shadowProjection).z).toBeCloseTo(1, 5);
    expect(new THREE.Vector3(0, 0, -156).applyMatrix4(a.shadowProjection).z).toBeCloseTo(1, 5);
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

describe('T-ENG-SHADER-5 真包写法：原生后端的转译', () => {
  const fragment = (src: string, fullscreen = true) => flat(desktopStage(src, 'fragment', { fullscreen }));
  it('旧的写法换成核心的：varying、旧函数名、gl_FragColor 和 gl_FragData 混用', () => {
    const out = fragment('#version 120\nvarying vec2 uv;\nuniform sampler2D s;\nvec4 f(){ return texelFetch2D(s, ivec2(0), 0); }\nvoid main(){ gl_FragColor = f(); gl_FragData[1] = texture2DLod(s, uv, 0.0); }');
    expect(out).toContain('in vec2 uv;');
    expect(out).toContain('return texelFetch(s, ivec2(0), 0);');
    expect(out).toContain('gl_FragData[0] = f();');
    expect(out).toContain('textureLod(s, uv, 0.0)');
  });
  it('透明裁剪只补给写 gl_FragData 的程序，自己声明输出的程序由包负责', () => {
    const legacy = fragment('#version 120\nvoid main(){ gl_FragData[0] = vec4(1.0); }', false);
    const modern = fragment('#version 330\nlayout(location = 0) out vec4 c;\nvoid main(){ c = vec4(1.0); }', false);
    expect(legacy).toContain('amAlphaRef');
    expect(modern).not.toContain('amAlphaRef');
  });
  it('片元读了、顶点没写或类型不同的 varying 在顶点里补上', () => {
    const vertex = desktopStage('#version 330\nout vec4 tone;\nvoid main(){ tone = vec4(1.0); gl_Position = ftransform(); }', 'vertex', { fullscreen: true });
    const linked = linkVaryings(vertex, desktopStage('#version 330\nin vec3 tone;\nflat in int missing;\nout vec4 c;\nvoid main(){ c = vec4(tone, float(missing)); }', 'fragment', { fullscreen: true }));
    expect(flat(linked.vertex)).toMatch(/out int missing;.*missing = int\(0\);/);
    expect(flat(linked.vertex)).toMatch(/out vec3 am_t_tone;/);
    expect(linked.fragment).toContain('in vec3 am_t_tone;');
  });
});

describe('T-ENG-SHADER-5 真包写法：选项和缓冲规则', () => {
  it('各处默认值不一致的同名宏不是选项，出现几次都一样', () => {
    const use = '#ifdef CUT\n#endif\n#ifdef GLOW\n#endif';
    const names = scanOptions({ 'a.fsh': `#define CUT\n#define GLOW\n${use}`, 'b.fsh': '// #define CUT', 'c.fsh': '#define CUT' }).map((o) => o.name);
    expect(names).toEqual(['GLOW']);
  });
  it('常量去掉 f、lf 后缀', () => {
    expect(parseDirectives('const float sunPathRotation = -40.0f;').constants.sunPathRotation).toBe('-40.0');
  });
  it('缓冲尺寸里的选项名换成数值', () => {
    const { data } = shaderFixture();
    data.files['lib/settings.glsl'] = '#define RES 128 // [64 128 256]\n';
    data.files['shaders.properties'] = 'size.buffer.colortex7 = RES RES';
    expect(prepare(data, { RES: '256' }).config.properties['size.buffer.colortex7']).toBe('256 256');
  });
  it('翻转照 Iris：写过的默认翻，false 不翻，true 再翻一次，_pre 在整组之前', () => {
    const { data } = shaderFixture();
    data.files['shaders.properties'] = 'flip.deferred_pre.colortex1 = true\nflip.composite.colortex0 = false\nflip.composite.gaux1 = true\nflip.composite2.colortex3 = true';
    const pack = prepare(data, {});
    expect(flips(pack, 'deferred_pre')).toEqual([1]);
    expect(flips(pack, 'composite', [0, 2])).toEqual([2, 4]);
    expect(flips(pack, 'composite2', [3])).toEqual([3, 3]);
    expect(flips(pack, 'composite1', [5])).toEqual([5]);
  });
  it('实心、镂空的方块和各种阴影有自己的程序时用自己的，没有就退回通用的', () => {
    const { data } = shaderFixture();
    for (const ext of ['vsh', 'fsh']) {
      data.files[`gbuffers_terrain_cutout.${ext}`] = data.files[`gbuffers_basic.${ext}`]!;
      data.files[`shadow_water.${ext}`] = data.files[`shadow.${ext}`]!;
    }
    const { programs } = prepare(data, {});
    expect(resolveLayer('terrain', programs, true)?.name).toBe('gbuffers_terrain_cutout');
    expect(resolveLayer('terrain', programs)?.name).toBe('gbuffers_basic');
    expect(resolveShadow('water', programs)?.name).toBe('shadow_water');
    expect(resolveShadow('terrain', programs, true)?.name).toBe('shadow');
    expect(programs.get('shadow_water')?.fullscreen).toBe(false);
  });
  it('矩阵下标只写一个时是整列；算不出来的自定义变量记一条提示', () => {
    const { data } = shaderFixture();
    data.files['shaders.properties'] = 'uniform.float.column = gbufferModelViewInverse.1.y\nuniform.float.wrong = eyeAltitude.w';
    const { config } = prepare(data, {});
    const matrix = Array.from({ length: 16 }, (_, i) => i);
    expect(config.uniforms({ gbufferModelViewInverse: matrix, eyeAltitude: 3 })).toEqual({ column: 5, wrong: 0 });
    config.uniforms({ gbufferModelViewInverse: matrix, eyeAltitude: 3 });
    expect(config.diagnostics.filter((d) => d.includes('wrong'))).toHaveLength(1);
  });
  it('声明了却没写的输出不参与绘制', () => {
    const { data } = shaderFixture();
    data.files['shadow.fsh'] = '#version 330\nlayout(location = 0) out vec4 unused;\nlayout(location = 1) out vec4 used;\n/* RENDERTARGETS: 0,1 */\nvoid main(){ used = vec4(1.0); }';
    expect([...prepare(data, {}).programs.get('shadow')!.written!]).toEqual([1]);
  });
  it('每帧固定走百分之几的自动曝光，预热时走快些', () => {
    const { data } = shaderFixture();
    data.files['final.fsh'] = `#version 120
#define SPEED 0.02
uniform sampler2D colortex0;
void main(){ float tempExposure = 1.0, exposure = 4.0; gl_FragColor = vec4(mix(tempExposure, sqrt(exposure), SPEED)); }`;
    const text = flat(prepare(data, {}).programs.get('final')!.fragment);
    expect(text).toMatch(/max\(float\( ?0\.02 ?\), ?amAdapt\)/);
    expect(text).toMatch(/uniform (?:highp )?float amAdapt;/);
  });
  it('光影要用游戏贴图时给自制的替代：云是格子，图集是白色，其余是紫黑格', () => {
    expect(gameTexture('minecraft:textures/environment/clouds.png')).toMatchObject({ width: 256, height: 256 });
    expect([...gameTexture('minecraft:textures/atlas/blocks.png').data]).toEqual([255, 255, 255, 255]);
    expect(gameTexture('some:textures/x.png').data).not.toEqual(gameTexture('minecraft:textures/atlas/blocks.png').data);
  });
});
