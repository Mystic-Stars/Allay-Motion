// 真包里遇到过的写法，每类一个自制的最小例子。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matchVaryings, translate, uniformDefaults } from '../../packages/engine/src/shaders/glsl';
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
