// 灯光的纯计算部分（docs/02-engine.md 2.12.1）：阴影范围、灯的状态、发光等级、材质只在带灯光的合成里才改。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blockLuminance } from '../../packages/assets/src/index';
import { makeMaterial } from '../../packages/engine/src/blocks';
import { fitShadowCamera, LightRig, LightState, originalCompile } from '../../packages/engine/src/lighting';
import { createEntityMaterial } from '../../packages/engine/src/player-model';
import { createStageCamera } from '../../packages/engine/src/stage';
import type { SetupContext } from '../../packages/template-sdk/src/index';

// three 装在引擎包里，按引擎的那一份导入（同 T-ANIM-1）
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Shader = { uniforms: object; vertexShader: string; fragmentShader: string };

const STAGE = { width: 1920, height: 1080, aspect: 16 / 9, fps: 60, pixelScale: 1 };

describe('T-ENG-LIT 灯光', () => {
  it('T-ENG-LIT-8 阴影相机罩住镜头到 shadowDistance 的整段视野，镜头平移、转动时格子大小不变、按格子对齐', () => {
    const view = createStageCamera(STAGE, 40);
    const toLight = new THREE.Vector3(0.5, 1, 0.4).normalize();
    const cam = new THREE.OrthographicCamera();
    const texels = new Set<number>();
    for (let i = 0; i < 20; i++) {
      view.position.set(i * 37.3, 200 + i, 1500 - i * 11.7);
      view.rotation.set(-0.2, i * 0.3, 0);
      view.updateMatrixWorld();
      const texel = fitShadowCamera(cam, view, toLight, 4000, 4096);
      texels.add(texel);
      // 视野里从近平面到 4000 的四条边都落在阴影贴图里
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
        for (const d of [40, 1500, 4000]) {
          const p = new THREE.Vector3(x, y, -1).applyMatrix4(view.projectionMatrixInverse);
          p.multiplyScalar(d / -p.z).applyMatrix4(view.matrixWorld).project(cam);
          expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThanOrEqual(1.001);
        }
      const o = new THREE.Vector3().applyMatrix4(cam.matrixWorldInverse);
      expect(Math.abs(o.x / texel - Math.round(o.x / texel))).toBeLessThan(1e-3);
      expect(Math.abs(o.y / texel - Math.round(o.y / texel))).toBeLessThan(1e-3);
    }
    expect(texels.size).toBe(1);
  });

  it('T-ENG-LIT-9 setLighting 校验并抄一份；熄灭的灯不占位，投影子的最多一个', () => {
    const s = new LightState();
    expect(s.on).toBe(false);
    const sun = { direction: [0, -2, 0] as [number, number, number], intensity: 0.5, castShadow: true };
    s.set({ ambient: [{ intensity: 0.25 }, { color: 0xff0000, intensity: 0.5 }], directional: [{ direction: [1, 0, 0], intensity: 0 }, sun], point: [{ position: [1, 2, 3], range: 10, intensity: 0 }, { position: [4, 5, 6], range: 10 }] });
    expect(s.on).toBe(true);
    expect(s.ambient.toArray()).toEqual([0.75, 0.25, 0.25]);
    expect([s.dirCount, s.shadowIndex, s.pointCount]).toEqual([1, 0, 1]);
    expect(s.dir[0]!.y).toBe(1);
    expect(s.point[0]!.toArray()).toEqual([4, 5, 6, 10]);
    sun.direction[0] = 9;
    expect(s.dir[0]!.x).toBeCloseTo(0);
    expect(() => s.set({ directional: [sun, sun] })).toThrow(/only one/);
    expect(() => s.set({ point: Array.from({ length: 17 }, () => ({ position: [0, 0, 0] as const, range: 1 })) })).toThrow(/at most 16/);
    expect(() => s.set({ point: [{ position: [0, Number.NaN, 0], range: 1 }] })).toThrow(/finite/);
    s.set(null);
    expect(s.on).toBe(false);
  });

  it('T-ENG-LIT-10 只改放进带灯光的合成里的材质，每份材质只改一次；别的材质的着色器程序不变', () => {
    const tex = new THREE.Texture();
    const outside = makeMaterial(tex, 'opaque', false, true);
    const inside = makeMaterial(tex, 'opaque', false, true);
    const own = new THREE.MeshBasicMaterial();
    const key = outside.customProgramCacheKey();
    const scene = new THREE.Scene();
    const entity = createEntityMaterial(tex);
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), [inside, own]), new THREE.Mesh(new THREE.BufferGeometry(), entity));
    const rig = new LightRig();
    const plainCompile = own.onBeforeCompile;
    rig.patchScene(scene);
    rig.patchScene(scene);
    expect(inside.customProgramCacheKey()).toBe(`${key}|allay-lit-surface`);
    expect(originalCompile(inside).key).toBe(key);
    expect(outside.customProgramCacheKey()).toBe(key);
    // 模板自己做的材质不动
    expect(own.onBeforeCompile).toBe(plainCompile);
    // 三种着色器的替换点都在（换不上会抛错）
    for (const [m, lib] of [[inside, THREE.ShaderLib.basic], [entity, entity]] as const) {
      const shader: Shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
      m.onBeforeCompile(shader as never, null as never);
      expect(shader.fragmentShader).toContain('litLight(uLitSurface.y)');
      expect(shader.vertexShader).toContain('vLitPos =');
    }
  });

  it('T-ENG-LIT-11 发光等级按方块状态取', () => {
    const levels = Object.entries({
      'minecraft:glowstone': 15,
      'minecraft:lantern[hanging=true,waterlogged=false]': 15,
      'minecraft:redstone_lamp': 0,
      'minecraft:redstone_lamp[lit=true]': 15,
      'minecraft:furnace[facing=north,lit=true]': 13,
      'minecraft:campfire[lit=false]': 0,
      'minecraft:campfire': 15,
      'minecraft:white_candle[candles=3,lit=true]': 9,
      'minecraft:candle[candles=3,lit=false]': 0,
      'minecraft:waxed_exposed_copper_bulb[lit=true,powered=false]': 12,
      'minecraft:stone': 0,
      'other:glowstone': 0,
      'not a state': 0,
    });
    for (const [state, level] of levels) expect(blockLuminance(state), state).toBe(level);
  });
});
