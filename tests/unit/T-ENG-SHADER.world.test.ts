import { describe, expect, it, vi } from 'vitest';
import { Device } from '../../packages/engine/src/shaders/device';
import { inspectShaderPack, prepare, resolveLayer } from '../../packages/engine/src/shaders/programs';
import { shaderIssueOf } from '../../packages/template-sdk/src';
import { bufferSize } from '../../packages/engine/src/shaders/targets';
import { shaderFixture } from '../fixtures/shader-pack';
import { createGlintMaterial } from '../../packages/engine/src/glint';
import { markLayer, splitScene } from '../../packages/engine/src/shaders/scene';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

describe('T-ENG-SHADER-4 世界通道规划和资源释放', () => {
  it('主世界目录自成一套、不和根目录合并，透传目标编号、常量与选项，按数字排序', () => {
    const { data } = shaderFixture();
    const { files } = data;
    toOverworld(files);
    for (const ext of ['vsh', 'fsh']) {
      files[`world0/composite10.${ext}`] = files[`composite.${ext}`]!;
      files[`composite3.${ext}`] = files[`composite.${ext}`]!;
    }
    files['world0/composite2.fsh'] = files['composite.fsh']!.replace('DRAWBUFFERS:0', 'DRAWBUFFERS:3');
    files['world0/composite2.vsh'] = files['composite.vsh']!;
    const pack = prepare(data, {});
    expect(pack.composite.map(p => p.name)).toEqual(['composite', 'composite2', 'composite10']);
    expect(pack.composite[1]!.targets).toEqual([3]);
    expect(pack.constants.shadowMapResolution).toBe('32');
    expect(resolveLayer('terrain', pack.programs)?.targets).toEqual([0, 10]);
    expect(resolveLayer('overlay', pack.programs)).toBeUndefined();
    expect(bufferSize('0.5 128', 1920, 1080)).toEqual([960, 128]);
  });
  it('附魔光效不交给包画，留到光影画完再叠', () => {
    const scene = new THREE.Scene();
    const item = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const glint = new THREE.Mesh(item.geometry, createGlintMaterial(new THREE.Texture(), null, 'item'));
    scene.add(markLayer(new THREE.Group().add(item, glint), 'hand', 'minecraft:netherite_sword'));
    const { world, overlay } = splitScene(scene, new THREE.PerspectiveCamera());
    expect(world.map((draw) => draw.mesh)).toEqual([item]);
    expect(overlay).toEqual([glint]);
  });
  it('显存先记账，分配失败时也释放先前建立的全部资源且只释放一次', () => {
    const remove = vi.fn();
    const gl = {
      getParameter: () => 16384, getExtension: () => null, createBuffer: () => ({}), createFramebuffer: () => ({}), createVertexArray: () => ({}), createSampler: () => ({}),
      deleteBuffer: remove, deleteFramebuffer: remove, deleteVertexArray: remove, deleteSampler: remove, samplerParameteri: vi.fn(),
    } as unknown as WebGL2RenderingContext;
    const device = new Device(gl);
    device.buffer();
    device.reserve(128, 'scene');
    device.reserve(256, 'targets');
    expect(() => device.image(16384, 16384, 'RGBA16F')).toThrow(/budget/);
    expect(device.bytes()).toBe(384);
    device.release('scene');
    expect(device.bytes('scene')).toBe(0);
    expect(device.bytes()).toBe(256);
    device.release('targets');
    expect(device.bytes()).toBe(0);
    expect(remove).toHaveBeenCalledTimes(3);
    device.dispose();
    device.dispose();
    expect(remove).toHaveBeenCalledTimes(4);
  });
  it('生效程序的不支持阶段在分配 GPU 对象前就有文件名、原因和结构化分类', () => {
    for (const [file, kind] of [['gbuffers_basic.gsh', 'geometry'], ['setup.csh', 'compute'], ['composite_a.csh', 'compute'], ['composite.tes', 'tessellation'], ['shadow.tcs', 'tessellation']] as const) {
      const { data } = shaderFixture();
      data.files[file] = 'void main(){}';
      const error = thrown(() => prepare(data, {}));
      expect(error.message).toMatch(new RegExp(`${kind}.*${file.replace('.', '\\.')}`));
      expect(shaderIssueOf(error)).toEqual({ code: kind, detail: `${kind}: ${file}` });
    }
  });
  it('忽略非入口、其他维度、被关掉、有主世界目录时的根目录和孤立的阶段', () => {
    const cases: Record<string, string>[] = [
      { 'extra.gsh': '', 'lib/common.gsh': '', 'lib/setup.csh': '', 'old.csh': '' },
      { 'world-1/composite.gsh': '', 'world-1/composite.vsh': '', 'world-1/composite.fsh': '', 'world1/setup.csh': '' },
      { 'setup.csh': '', 'composite.gsh': '', 'shaders.properties': 'program.setup.enabled = false\nprogram.composite.enabled = false' },
      { 'composite.gsh': '', 'world0/composite.vsh': VSH, 'world0/composite.fsh': FSH },
      { 'world0/composite5.gsh': '', 'world0/prepare4.tcs': '' },
      { 'composite.csh': '', 'composite_a.csh': '', 'world0/composite.vsh': VSH, 'world0/composite.fsh': FSH },
      { 'world0/composite3_a.csh': '', 'shaders.properties': 'program.world0/composite3.enabled = false' },
    ];
    for (const extra of cases) {
      const { data } = shaderFixture();
      if (Object.keys(extra).some((name) => name.startsWith('world0/'))) toOverworld(data.files);
      Object.assign(data.files, extra);
      expect(() => prepare(data, {})).not.toThrow();
    }
  });
  it('主世界目录的程序被关掉就没有了，不退回根目录；dimension.properties 可以改目录名', () => {
    const { data } = shaderFixture();
    toOverworld(data.files);
    Object.assign(data.files, { 'world0/composite.vsh': VSH, 'world0/composite.fsh': FSH, 'world0/composite.gsh': '' });
    expect(shaderIssueOf(thrown(() => prepare(data, {})))?.code).toBe('geometry');
    data.files['shaders.properties'] += '\nprogram.world0/composite.enabled = false';
    expect(prepare(data, {}).composite).toEqual([]);
    // 指到别的目录后 world0 不再生效；目录里没有程序时用根目录
    data.files['dimension.properties'] = 'dimension.day = minecraft:overworld *\ndimension.world-1 = minecraft:the_nether';
    expect(prepare(data, {}).composite[0]!.fragment).toContain('clock');
    data.files['day/final.vsh'] = VSH;
    data.files['day/final.fsh'] = FSH;
    expect([...prepare(data, {}).programs.keys()]).toEqual(['final']);
  });
  it('程序开关跟着可调选项走，world0 专用开关优先', () => {
    const { data } = shaderFixture();
    Object.assign(data.files, {
      'world0/final.vsh': VSH, 'world0/final.fsh': FSH, 'world0/setup.csh': '',
      'lib/settings.glsl': '#define VOXELS // 体素',
      'shaders.properties': 'program.setup.enabled = false\nprogram.world0/setup.enabled = VOXELS',
    });
    expect(inspectShaderPack(data).options.map(o => o.name)).toContain('VOXELS');
    expect(shaderIssueOf(thrown(() => prepare(data, {})))?.code).toBe('compute');
    expect(() => prepare(data, { VOXELS: 'false' })).not.toThrow();
  });
  it('预处理后才发现的不支持写法也带结构化分类', () => {
    const { data } = shaderFixture();
    data.files['final.fsh'] = '#version 430\nlayout(std430) buffer Data { float v[]; };\nvoid main(){ gl_FragColor = vec4(v[0]); }';
    expect(shaderIssueOf(thrown(() => prepare(data, {})))?.code).toBe('unsupported');
  });
  it('inspectShaderPack：不支持的包也读得出选项，并带 lang/*.lang 的本地化文字', () => {
    const { data } = shaderFixture();
    Object.assign(data.files, {
      'setup.csh': '',
      'composite.fsh': data.files['composite.fsh']!.replace('#version 120', '#version 120\n#define GAIN 1.0 // [0.5 1.0 1.5]'),
      'lang/en_US.lang': '# comment\noption.GAIN=Gain\nvalue.GAIN.1.5=High\n',
      'lang/zh_CN.lang': 'option.GAIN=增益\n',
      'world0/lang/xx.lang': 'option.GAIN=no',
    });
    const info = inspectShaderPack(data);
    expect(info.options.map((o) => o.name)).toContain('GAIN');
    expect(info.lang).toEqual({ en_us: { 'option.GAIN': 'Gain', 'value.GAIN.1.5': 'High' }, zh_cn: { 'option.GAIN': '增益' } });
    expect(() => prepare(data, {})).toThrow(/compute/);
    data.files['shaders.properties'] = '#if 1\n'.repeat(65);
    expect(inspectShaderPack(data)).toMatchObject({ lang: info.lang, options: info.options });
  });
});

const VSH = '#version 120\nvarying vec2 coord;\nvoid main(){ coord = gl_MultiTexCoord0.xy; gl_Position = ftransform(); }';
const FSH = '#version 120\n/* DRAWBUFFERS:0 */\nuniform sampler2D colortex0;\nvarying vec2 coord;\nvoid main(){gl_FragData[0]=texture2D(colortex0,coord);}';

/** 把根目录的程序搬进 world0 */
function toOverworld(files: Record<string, string>) {
  for (const name of Object.keys(files)) if (/^[^/]+\.[vf]sh$/.test(name)) files[`world0/${name}`] = files[name]!;
}

function thrown(f: () => unknown): Error {
  try {
    f();
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error('expected an error');
}
