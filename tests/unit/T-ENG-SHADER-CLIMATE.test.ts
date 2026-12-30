// 维度从受信任的宿主设定选择，群系和雨雪强度只作为绘制参数。全部使用自制着色器。
import { describe, expect, it } from 'vitest';
import { BIOME_CLIMATES } from '../../packages/assets/src';
import { shaderSettingsSchema, hostPackSchema, sameShaderProgram, hostRequestSchema } from '../../packages/template-sdk/src';
import { evaluate } from '../../packages/engine/src/shaders/expression';
import { skyAt, packView } from '../../packages/engine/src/shaders/frame';
import { dimensionFolder } from '../../packages/engine/src/shaders/properties';
import { prepare } from '../../packages/engine/src/shaders/programs';
import { sceneClimate } from '../../packages/engine/src/shaders/world';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { shaderFixture } from '../fixtures/shader-pack';
import { runAnimation, THREE } from './helpers/anim-runtime';

const packId = 'a'.repeat(64);
const shader = { packId, name: 'fixture', enabled: true, options: {} };

describe('T-ENG-SHADER-CLIMATE 光影环境', () => {
  it('维度变更重编译，天气变更不换程序；非法目录和帧中换维度均拒绝', () => {
    const changed = shaderSettingsSchema.parse({ ...shader, dimension: 'the_nether', climate: { biome: 'swamp', weather: 'rain', strength: 0.5 } });
    expect(sameShaderProgram(shader, changed)).toBe(false);
    expect(sameShaderProgram({ ...shader, dimension: 'overworld' }, shader)).toBe(true);
    expect(sameShaderProgram(changed, { ...shader, dimension: 'the_nether' })).toBe(true);
    expect(shaderSettingsSchema.safeParse({ ...changed, climate: { weather: 'snow', strength: 2 } }).success).toBe(false);
    const connect = IPC_ARGS[IPC.gl.connect];
    expect(connect.safeParse([1, packId, {}]).success).toBe(true);
    expect(connect.safeParse([1, packId, {}, 'the_end']).success).toBe(true);
    expect(connect.safeParse([1, packId, {}, '../shader']).success).toBe(false);
    const { data } = shaderFixture();
    expect(hostPackSchema.safeParse({ data, options: {}, dimension: 'the_end' }).success).toBe(true);
    expect(hostPackSchema.safeParse({ data, options: {}, dimension: 'world42' }).success).toBe(false);
    const frame = {
      type: 'frame', seq: 1, width: 16, height: 16, t: 0, fps: 30, fresh: true, opaque: true, sampling: { sample: 0, samples: 1, more: false, glow: false },
      camera: { projection: Array<number>(16).fill(1), world: Array<number>(16).fill(1) }, scene: { climate: changed.climate }, points: [], geometries: [], textures: [], draws: [],
    };
    expect(hostRequestSchema.safeParse(frame).success).toBe(true);
    expect(hostRequestSchema.safeParse({ ...frame, scene: { dimension: 'the_end' } }).success).toBe(false);
  });

  it('WebGL 和原生准备阶段选同一个维度，支持 dimension.properties 与通配规则', () => {
    const { data } = shaderFixture();
    const { files } = data;
    for (const folder of ['world0', 'world-1', 'world1']) {
      for (const ext of ['vsh', 'fsh']) files[`${folder}/gbuffers_basic.${ext}`] = files[`gbuffers_basic.${ext}`]!;
    }
    files['world-1/gbuffers_basic.fsh'] = files['world-1/gbuffers_basic.fsh']!.replace('0,10', '0,9');
    for (const native of [true, false]) {
      expect(prepare(data, {}, native, 'the_nether').programs.get('gbuffers_basic')?.targets).toEqual([0, 9]);
      expect(prepare(data, {}, native, 'the_end').programs.get('gbuffers_basic')?.targets).toEqual([0, 10]);
    }
    files['dimension.properties'] = 'dimension.world1=minecraft:the_nether\ndimension.world0=*';
    expect(dimensionFolder(files, {}, 'the_nether')).toBe('world1/');
    expect(dimensionFolder(files, {}, 'the_end')).toBe('world0/');
    const onlyMain = Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith('world0/')));
    expect(() => prepare({ ...data, files: onlyMain }, {}, false, 'the_nether')).toThrow(/the_nether/);
  });

  it('表达式与天空参数共用群系映射，天气强度、雨雪和非主世界都能单独覆盖', () => {
    const view = packView(new THREE.PerspectiveCamera(), []);
    const old = skyAt(0, view, {}, 0, 128).values;
    expect(old).toMatchObject({ biome: 1, biome_category: 5, rainfall: 0.4, rainStrength: 0, temperature: 0.8, hasSkylight: true });
    const climate = { weather: 'thunder', biome: 'swamp', strength: 0.75 } as const;
    const wet = skyAt(0, view, { climate }, 0, 128).values;
    expect(wet).toMatchObject({ biome: BIOME_CLIMATES.swamp.id, rainStrength: 0.75, wetness: 0.75, thunderStrength: 0.75 });
    expect(evaluate('biome == BIOME_SWAMP && biome_category == CAT_SWAMP', { biome: wet.biome, biome_category: wet.biome_category })).toBe(true);
    const snow = sceneClimate({ weather: 'animation', strength: 0.5, biome: 'snowy_plains' }, { weather: 'snow', strength: 0.6 });
    expect(skyAt(0, view, { climate: snow }, 0, 128).values).toMatchObject({ rainStrength: 0.3, wetness: 0, biome_precipitation: 2 });
    expect(sceneClimate(climate, snow)).toEqual(climate);
    expect(skyAt(0, view, { climate }, 0, 128, undefined, 'the_nether').values).toMatchObject({ rainStrength: 0, hasCeiling: true, hasSkylight: false });
  });

  it('动画雨雪量按图层可见区间与不透明度联动，倒着取帧也不会残留', async () => {
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('weather'), duration: 3, layers: [
      { id: 'scene', name: 'scene', type: 'group', composite: true, scene3d: true, props: {} },
      { id: 'rain', name: 'rain', type: 'fx', kind: 'rain', parent: 'scene', from: 1, to: 2, count: 32, splash: 0, props: { amount: 0.8, opacity: 0.5 } },
      { id: 'snow', name: 'snow', type: 'fx', kind: 'snow', parent: 'scene', from: 2, count: 32, props: { amount: 0.7 } },
    ] });
    const run = await runAnimation(doc);
    const at = (t: number) => { run.instance.update(t); return run.weatherAt(t)?.climate; };
    expect(at(2.2)).toMatchObject({ weather: 'snow', strength: 0.7 });
    expect(at(0.1)).toMatchObject({ weather: 'clear', strength: 0 });
    expect(at(1.2)).toMatchObject({ weather: 'rain', strength: 0.4 });
    expect(at(2.2)).toMatchObject({ weather: 'snow', strength: 0.7 });
  });
});
