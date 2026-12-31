// 灯光的纯计算部分（docs/02-engine.md 2.12.1）：阴影范围、灯的状态、发光等级、材质只在带灯光的合成里才改。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blockLuminance } from '../../packages/assets/src/index';
import { makeMaterial } from '../../packages/engine/src/blocks';
import { fadePasses, fitShadowCamera, LightRig, LightState, originalCompile, sceneOpacities, setSurface } from '../../packages/engine/src/lighting';
import { FIGURES, groupLines, lineIdFor, lineIdOf, numberLines } from '../../packages/engine/src/look-lines';
import { createEntityMaterial } from '../../packages/engine/src/player-model';
import { createStageCamera } from '../../packages/engine/src/stage';
import type { SetupContext } from '../../packages/template-sdk/src/index';

// three 装在引擎包里，按引擎的那一份导入（同 T-ANIM-1）
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Shader = { uniforms: object; vertexShader: string; fragmentShader: string };

const STAGE = { width: 1920, height: 1080, aspect: 16 / 9, fps: 60, pixelScale: 1 };

describe('T-ENG-LIT 灯光', () => {
  it('T-ENG-LIT-17 描边的材质编号只看这个场景：先画过别的也一样，和贴图名算的不撞；几层算一种，叠加层不参与，镂空的是负的', () => {
    const texture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const [stone, leaf, overlay] = [makeMaterial(texture(), 'opaque', false, false), makeMaterial(texture(), 'cutout', false, true), makeMaterial(texture(), 'cutout', true, false)];
    const layers = [new THREE.MeshBasicMaterial({ map: texture() }), new THREE.MeshBasicMaterial({ map: texture(), polygonOffset: true })];
    for (const m of layers) groupLines(layers, m);
    const scene = [stone, leaf, overlay, ...layers];
    const ids = () => {
      numberLines(scene);
      return scene.map(lineIdFor);
    };
    const first = ids();
    numberLines(Array.from({ length: 50 }, () => new THREE.MeshBasicMaterial()));
    expect(ids()).toEqual(first);
    expect(first[1]).toBeLessThan(0);
    expect(first[2]).toBe(0);
    expect(first[4]).toBe(first[3]);
    expect(new Set(first).size).toBe(4);
    // 人物、生物单独一段，倒角靠它认出来；不占方块的编号
    const skin = createEntityMaterial(texture());
    numberLines([skin, ...scene]);
    expect(lineIdFor(skin)).toBeGreaterThanOrEqual(FIGURES);
    expect(scene.map(lineIdFor)).toEqual(first);
    expect(Math.max(...first)).toBeLessThan(FIGURES);
    for (const id of first) if (id !== 0) expect(Math.abs(id)).toBeGreaterThanOrEqual(2048);
    expect(lineIdOf('minecraft:block/stone')).toBeLessThan(2048);
  });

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

  it('T-ENG-LIT-12 投影子的点光源多过 4 盏时取离镜头最近的，换盏时影子先淡到 0，和设灯的先后无关', () => {
    const s = new LightState();
    const lamp = (x: number, castShadow = true) => ({ position: [x, 0, 0] as const, range: 100, castShadow });
    const cam = new THREE.PerspectiveCamera();
    const pick = (x: number) => {
      cam.position.set(x, 0, 0);
      cam.updateMatrixWorld(true);
      s.pickShadows(cam);
      return new Map(s.order.slice(0, s.pointShadows).map((l, i) => [s.point[l]!.x, s.strength[i]!]));
    };
    // 不超过 4 盏：照旧都投，没勾选的排在后面
    s.set({ point: [lamp(5, false), lamp(10), lamp(20)] });
    expect([...pick(0)]).toEqual([[10, 1], [20, 1]]);
    expect(s.order).toEqual([1, 2, 0]);
    s.set({ point: [0, 100, 200, 300, 400, 500].map((x) => lamp(x)) });
    expect([...pick(-100).keys()]).toEqual([0, 100, 200, 300]);
    expect(pick(-100).get(0)).toBe(1);
    // 镜头慢慢移过去：每盏灯影子的浓淡连续变化
    let last = pick(0);
    for (let x = 1; x <= 500; x++) {
      const now = pick(x);
      expect(now.size).toBe(4);
      for (const l of new Set([...last.keys(), ...now.keys()])) expect(Math.abs((now.get(l) ?? 0) - (last.get(l) ?? 0))).toBeLessThan(0.1);
      last = now;
    }
    const half = pick(180);
    pick(400);
    expect(pick(180)).toEqual(half);
  });

  it('T-ENG-LIT-16 聚光灯和点光源排在一起、分得开；面光的两条边互相垂直；照不到的面不画影子', () => {
    const s = new LightState();
    const rig = new LightRig();
    const at = [0, 0, 0] as const;
    const spot = { position: at, direction: [0, -2, 0] as const, range: 100, angle: 60, softness: 0.5, castShadow: true };
    s.set({ point: [{ position: at, range: 5 }], spot: [spot, { ...spot, direction: [0, 0, 0] as const }], area: [{ position: at, direction: [0, -1, 0], right: [1, 1, 0], width: 200, height: 100, castShadow: true }] });
    expect([s.pointCount, s.areaCount]).toEqual([2, 1]);
    expect(s.cone[0]!.w).toBe(-2);
    expect(s.cone[1]!.y).toBe(-1);
    expect(s.cone[1]!.w).toBeCloseTo(Math.cos(Math.PI / 6));
    expect(s.inner[1]).toBeCloseTo(Math.cos(Math.PI / 12));
    const a = s.area[0]!;
    [100, 0, 0].forEach((v, i) => expect(a.u.toArray()[i]).toBeCloseTo(v));
    [50, 0, 0].forEach((v, i) => expect([a.v.length(), a.u.dot(a.v), a.v.dot(a.direction)][i]).toBeCloseTo(v));
    s.pickShadows(new THREE.PerspectiveCamera());
    expect([s.pointShadows, s.areaShadows]).toEqual([1, 1]);
    // 面的先后是 +X −X +Y −Y +Z −Z：正上方照不到
    const faces = (f: (face: number) => unknown) => [0, 1, 2, 3, 4, 5].filter((i) => f(i) !== null);
    expect(faces((i) => rig.pointCamera(s, 0, i))).toEqual([3]);
    expect(faces((i) => rig.areaCamera(s, 0, i))).toEqual([0, 1, 3, 4, 5]);
    s.set({ spot: [{ ...spot, angle: 120 }] });
    s.pickShadows(new THREE.PerspectiveCamera());
    expect(faces((i) => rig.pointCamera(s, 0, i))).toEqual([0, 1, 3, 4, 5]);
    expect(() => s.set({ point: Array.from({ length: 9 }, () => ({ position: at, range: 1 })), spot: Array.from({ length: 8 }, () => spot) })).toThrow(/together/);
  });

  it('T-ENG-LIT-13 半透明的阈值：平均下来就是不透明度；取值少时分段准确，子帧够多时不多画', () => {
    // 一个输出像素（2 × 2 个超采样像素）里画出来的比例
    const cover = (o: number, all: number[] | null, n: number, cell: number) => {
      let sum = 0;
      for (let k = 0; k < n; k++) for (const p of fadePasses(all, k, n)) for (let q = 0; q < 4; q++) if (o >= p.base + p.quad * ((q + p.turn) & 3) + (p.fine * (cell + 0.5)) / 16) sum += p.weight / 4 / n;
      return sum;
    };
    expect(fadePasses([], 0, 1)).toHaveLength(1);
    expect(fadePasses([0.3], 0, 1)).toHaveLength(2);
    expect(fadePasses(null, 0, 1)).toHaveLength(4);
    for (const n of [4, 8, 16, 32]) expect(fadePasses([0.3], 0, n)).toHaveLength(1);
    for (const o of [0.02, 0.3, 0.5, 0.77, 0.99]) {
      expect(cover(o, [0.9, o], 1, 5)).toBeCloseTo(o);
      for (const n of [1, 2, 3, 4, 5, 8, 16]) {
        const cells = Array.from({ length: 16 }, (_, c) => cover(o, null, n, c));
        // 相邻像素之间最多差一级
        const step = 1 / (4 * n * fadePasses(null, 0, n).length);
        expect(Math.max(...cells) - Math.min(...cells)).toBeLessThanOrEqual(step + 1e-9);
        expect(Math.abs(cells.reduce((a, b) => a + b) / 16 - o)).toBeLessThanOrEqual(step / 16 + 1e-9);
      }
    }
  });

  it('T-ENG-LIT-14 数场景里的不透明度：看不见的、没登记的不算，太多时不逐个数', () => {
    const scene = new THREE.Scene();
    const add = (opacity: number) => {
      const o = new THREE.Mesh(new THREE.BufferGeometry(), makeMaterial(new THREE.Texture(), 'opaque', false, true));
      setSurface(o, { opacity });
      scene.add(o);
      return o;
    };
    add(1);
    add(0);
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ opacity: 0.4 })));
    expect(sceneOpacities(scene, 4)).toEqual([]);
    add(0.5);
    add(0.5);
    add(0.25).visible = false;
    expect(sceneOpacities(scene, 4)).toEqual([0.5]);
    add(0.6);
    expect(sceneOpacities(scene, 4)).toEqual([0.5, 0.6]);
    expect(sceneOpacities(scene, 1)).toBeNull();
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
