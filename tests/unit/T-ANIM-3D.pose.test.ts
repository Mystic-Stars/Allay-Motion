// 三维场景里的角色和镜头（docs/animation-editor.md 12.10）：弯肘弯膝、手持物微调、镜头跟随、落地对齐
import { describe, expect, it } from 'vitest';
import type { BakedBlock, StructureData } from '../../packages/assets/src/index';
import { setCameraFollow, setCameraTarget } from '../../apps/desktop/src/shared/animation/camera-edit';
import { cameraViewAt } from '../../apps/desktop/src/shared/animation/camera-math';
import { groundPath, groundStructures, groundY, surfaceAt } from '../../apps/desktop/src/shared/animation/ground';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { ROLES } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc, type Perspective } from '../../apps/desktop/src/shared/animation/schema';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { boxesGeometry } from '../../packages/engine/src/box-model';
import { bendSplit, splitBoxes } from '../../packages/engine/src/limb-bend';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import type { EntityOptions, PlayerOptions, PlayerSkin } from '../../packages/template-sdk/src/index';
import { runAnimation, THREE } from './helpers/anim-runtime';

const doc = (fields: object) => AnimationDocSchema.parse({ ...newAnimationDoc('Test'), ...fields });
const resources = { texture: async () => new THREE.DataTexture(new Uint8Array(64 * 64 * 4).fill(255), 64, 64) };
const fail = (message: string) => { throw new Error(message); };
// 真的物品放在手臂末端（ItemInHandLayer），这里只放一个点
const held = async () => { const g = new THREE.Group(); g.name = 'item'; g.position.set(-1, 10, -2); return g; };
const roles = {
  player: async (skin: PlayerSkin, opts?: PlayerOptions) => (await createPlayerHandle(resources, skin, opts, fail, held))!,
  entity: async (id: string, opts?: EntityOptions) => (await createEntityHandle(resources, id, opts, fail, undefined, held))!,
};
const refresh = (o: InstanceType<typeof THREE.Object3D>) => { let root = o; while (root.parent) root = root.parent; root.updateMatrixWorld(true); };
const at = (o: InstanceType<typeof THREE.Object3D>) => { refresh(o); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); };

describe('T-ANIM-3D 弯肘弯膝', () => {
  it('切开以后伸直时形状不变，弯起来两截共用切口上的点，长度不变', () => {
    const box = [{ uv: [40, 16] as [number, number], from: [-3, -2, -2] as [number, number, number], size: [4, 12, 4] as [number, number, number] }];
    const s = splitBoxes(boxesGeometry(box, 64, 64)!, 4);
    const P = () => s.geometry.getAttribute('position').array as Float32Array;
    s.geometry.computeBoundingBox();
    expect(s.geometry.boundingBox!.min.toArray()).toEqual([-3, -2, -2]);
    expect(s.geometry.boundingBox!.max.toArray()).toEqual([1, 10, 2]);
    // 6 个面里竖着的 4 个各切成两个
    expect(s.kind.length).toBe(10 * 4);
    for (const degrees of [30, 90, 150]) {
      bendSplit(s, 4, (-degrees * Math.PI) / 180);
      const ring = new Set<string>();
      for (let i = 0; i < s.kind.length; i++) if (s.kind[i] === 1) ring.add([0, 1, 2].map((k) => P()[i * 3 + k]!.toFixed(4)).join());
      expect(ring.size, `${degrees}`).toBe(4);
      // 手的那一头仍离关节 6 像素，往正面（−z）弯
      const ends = Array.from(s.kind.keys()).filter((i) => s.rest[i * 3 + 1] === 10);
      const mean = [1, 2].map((k) => ends.reduce((a, i) => a + P()[i * 3 + k]!, 0) / ends.length);
      expect(Math.hypot(mean[0]! - 4, mean[1]!)).toBeCloseTo(6);
      expect(mean[1]).toBeLessThan(0);
    }
    bendSplit(s, 4, 0);
    expect([...P()]).toEqual([...s.rest]);
  });

  it('文档里写了才切；手里的东西跟着前臂走；乱序恢复；僵尸能弯，猪没有关节也不报警告', async () => {
    const plain = { id: 'a', name: 'A', type: 'player', size: 100, items: { mainHand: 'minecraft:apple' }, props: {} };
    const count = async (layer: object) => {
      const run = await runAnimation(doc({ layers: [layer] }), {}, undefined, roles);
      run.instance.update(0);
      const arm = run.scene.getObjectByName('rightArm') ?? run.scene.getObjectByName('right_arm') ?? run.scene.getObjectByName('right_front_leg')!;
      return { run, arm, vertices: (arm.children[0] as InstanceType<typeof THREE.Mesh>).geometry.getAttribute('position').count };
    };
    const base = await count(plain);
    const bent = await count({ ...plain, props: { rightElbow: { keys: [{ t: 0, v: 0 }, { t: 1, v: 90 }] } } });
    expect(base.arm.getObjectByName('lower')).toBeUndefined();
    expect(bent.vertices).toBeGreaterThan(base.vertices);
    const item = () => at(bent.run.scene.getObjectByName('item')!);
    const straight = item();
    expect(straight.distanceTo(at(base.run.scene.getObjectByName('item')!))).toBeCloseTo(0);
    bent.run.instance.update(1);
    const up = item();
    // 前臂平举：手往上抬，并且往前（+z）。拿着东西时手臂本来就前抬 18°，所以往前的不多
    expect(up.z).toBeGreaterThan(straight.z + 5);
    expect(up.y).toBeGreaterThan(straight.y + 40);
    bent.run.instance.update(0.3);
    bent.run.instance.update(1);
    expect(item().toArray()).toEqual(up.toArray());
    const mob = { id: 'm', name: 'M', type: 'entity', props: { leftKnee: 40 } };
    expect((await count({ ...mob, entity: 'minecraft:zombie' })).arm.getObjectByName('lower')).toBeDefined();
    expect((await count({ ...mob, entity: 'minecraft:pig' })).arm.getObjectByName('lower')).toBeUndefined();
  });

  it('手持物微调：位移按角色自己的方向，缩放、旋转绕握着的地方；没写时不加东西', async () => {
    const make = async (props: object) => {
      const run = await runAnimation(doc({ layers: [{ id: 'a', name: 'A', type: 'player', size: 100, action: 'still', items: { mainHand: 'minecraft:apple' }, props: { rightArmX: 18, ...props } }] }), {}, undefined, roles);
      run.instance.update(0);
      return run.scene;
    };
    const base = await make({});
    expect(base.getObjectByName('grip')).toBeUndefined();
    const from = at(base.getObjectByName('item')!);
    // 18° 正好抵掉拿着东西时抬起的手臂；1 像素 = 100 × 0.9375 / 16
    const px = (100 * 0.9375) / 16;
    const moved = at((await make({ mainHandX: 2, mainHandY: 3, mainHandZ: 4 })).getObjectByName('item')!).sub(from);
    expect(moved.x).toBeCloseTo(2 * px);
    expect(moved.y).toBeCloseTo(3 * px);
    expect(moved.z).toBeCloseTo(4 * px);
    const scaled = (await make({ mainHandScale: 2 })).getObjectByName('item')!;
    refresh(scaled);
    expect(new THREE.Vector3().setFromMatrixScale(scaled.matrixWorld).x).toBeCloseTo(new THREE.Vector3().setFromMatrixScale(base.getObjectByName('item')!.matrixWorld).x * 2);
  });
});

describe('T-ANIM-3D 镜头跟随', () => {
  const key = (t: number, fields: object = {}) => ({ t, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 30, ...fields });
  const make = (motion: object) => doc({ duration: 2, layers: [{ id: 'hero', name: 'H', type: 'null', props: { x: { keys: [{ t: 0, v: 100 }, { t: 2, v: 500 }] }, y: 50 } }, { id: 'b', name: 'B', type: 'null', props: { x: -300 } }], camera: { type: 'perspective', fov: 30, motion } });
  const view = (d: AnimationDoc, t: number, target: [number, number, number]) => cameraViewAt(d.camera as Perspective & { motion: NonNullable<Perspective['motion']> }, t, 1080, ...target, {});

  it('跟随时位置从目标算起；看向偏移、对准程度；没写的旧镜头结果不变', () => {
    const plain = view(make({ keys: [key(0)], target: 'hero' }), 0, [100, 50, 0]);
    expect(plain.x).toBe(0);
    const follow = make({ keys: [key(0)], target: 'hero', follow: true });
    for (const x of [100, 500]) expect(view(follow, 0, [x, 50, 0])).toMatchObject({ x, y: 50 });
    expect(view(follow, 0, [100, 50, 0]).yaw).toBeCloseTo(0);
    const up = view(make({ keys: [key(0)], target: 'hero', follow: true, targetOffset: { y: 100 } }), 0, [100, 50, 0]);
    expect(up.pitch).toBeGreaterThan(0);
    const aim = make({ keys: [key(0, { aim: 0, yaw: 5 }), key(1, { aim: 1 })], target: 'hero' });
    expect(view(aim, 0, [100, 50, 0]).yaw).toBeCloseTo((5 * Math.PI) / 180);
    expect(view(aim, 1, [100, 50, 0]).yaw).toBeCloseTo(plain.yaw);
    expect(Math.abs(view(aim, 0.5, [100, 0, 0]).yaw - (2.5 * Math.PI) / 180)).toBeLessThan(Math.abs(plain.yaw));
  });

  it('打开、关掉跟随和换目标都换算镜头键，键上的位置不变；去掉目标时跟随一起去掉', () => {
    const d = make({ keys: [key(0, { x: 10 }), key(2, { x: 20 })], target: 'hero' });
    const on = setCameraFollow(d, true, easeEval)!;
    expect(on.motion).toMatchObject({ follow: true, keys: [{ x: -90, y: -50 }, { x: -480, y: -50 }] });
    const back = setCameraFollow({ ...d, camera: on }, false, easeEval)!;
    expect(back).toEqual(d.camera);
    expect(setCameraFollow(d, false, easeEval)).toBeNull();
    const other = setCameraTarget({ ...d, camera: on }, 'b', easeEval)!;
    expect(other.motion).toMatchObject({ target: 'b', follow: true, keys: [{ x: 310, y: 0 }, { x: 320, y: 0 }] });
    const none = setCameraTarget({ ...d, camera: on }, undefined, easeEval)!;
    expect(none.motion).toMatchObject({ keys: [{ x: 10 }, { x: 20 }] });
    expect(none.motion).not.toHaveProperty('follow');
    expect(() => AnimationDocSchema.parse({ ...d, camera: other })).not.toThrow();
  });
});

describe('T-ANIM-3D 落地', () => {
  const quad = (y: number) => ({ dir: 'up', pos: [0, y, 0, 0, y, 1, 1, y, 1, 1, y, 0], uv: [], texture: 'x', cull: null, tint: null, shade: true });
  const block = (y: number) => ({ parts: [{ choices: [{ weight: 1, quads: [quad(y), { ...quad(y), dir: 'north' }] }] }], fluid: null }) as unknown as BakedBlock;
  // 4 × 5 × 1：x 0、1 是一格高的地面，x 2 上面多半块，x 3 上面多一格；y 4 是屋顶
  const cells = new Uint16Array(4 * 5);
  const put = (x: number, y: number, v: number) => { cells[y * 4 + x] = v; };
  for (let x = 0; x < 4; x++) { put(x, 0, 1); put(x, 4, 1); }
  put(2, 1, 2);
  put(3, 1, 1);
  const town = { data: { size: [4, 5, 1], blocks: cells } as unknown as StructureData, baked: [null, block(1), block(0.5)] };
  const scene = (hero: object, structure: object = {}) => resolveDoc(doc({ duration: 4, layers: [
    { id: 's', name: 'S', type: 'group', composite: true, scene3d: true },
    { id: 'town', name: 'T', type: 'structure', structure: 'minecraft:x', size: 100, parent: 's', props: { x: 50, y: -300 }, ...structure },
    { id: 'hero', name: 'H', type: 'player', size: 100, parent: 's', ...hero },
  ] }));
  const loaded = new Map([['town', town]]);

  it('取脚能迈上去的最高表面，头顶的不算；都在上面时取最低的', () => {
    expect(surfaceAt(town, 0.5, 0.5, 1.5)).toBe(1);
    expect(surfaceAt(town, 2.5, 0.5, 2)).toBe(1.5);
    expect(surfaceAt(town, 0.5, 0.5, 10)).toBe(5);
    expect(surfaceAt(town, 0.5, 0.5, 0.2)).toBe(1);
    expect(surfaceAt(town, 9, 0.5, 5)).toBeNull();
  });

  it('当前帧落地：结构挪过、转过、放大过都算对；脚下没有东西或者歪着放时为 null', () => {
    const half = (ROLES.player.size[1] * 100) / 2;
    // 结构原点在底面中心 (50, −300)：x −100 在最左那一格
    const d = scene({ props: { x: -100, y: 0 } });
    expect(groundStructures(d, 'hero')).toEqual([{ layer: 'town', structure: 'minecraft:x' }]);
    // 屋顶在 −300 + 500 = 200，脚在 −100，只能站到一格高的地面
    expect(groundY(d, 'hero', 0, easeEval, loaded)).toBeCloseTo(-200 + half);
    expect(groundY(scene({ props: { x: 200, y: 0 } }), 'hero', 0, easeEval, loaded)).toBeCloseTo(-100 + half);
    // 转半圈：左右对调
    expect(groundY(scene({ props: { x: -100, y: 0 } }, { props: { x: 50, y: -300, rotY: 180 } }), 'hero', 0, easeEval, loaded)).toBeCloseTo(-100 + half);
    expect(groundY(scene({ props: { x: -300, y: 0 } }, { props: { x: 50, y: -300, scale: 2 } }), 'hero', 0, easeEval, loaded)).toBeCloseTo(-100 + half);
    expect(groundY(scene({ props: { x: 900 } }), 'hero', 0, easeEval, loaded)).toBeNull();
    expect(groundY(scene({ props: { rotX: 20 } }), 'hero', 0, easeEval, loaded)).toBeNull();
  });

  it('沿途落地：一级一级走上去，平的一段只留两头', () => {
    const d = scene({ props: { x: { keys: [{ t: 0, v: -130 }, { t: 4, v: 230 }] }, y: 0 } });
    const keys = groundPath(d, 'hero', 0, 4, easeEval, loaded)!;
    const heights = [...new Set(keys.map((k) => k.v))];
    expect(heights).toEqual([-100, -50, 0]);
    expect(keys.length).toBeLessThanOrEqual(8);
    d.layers.find((l) => l.id === 'hero')!.props.y = { keys };
    for (const t of [0.5, 2.5, 3.8]) expect(propValue(d.layers.find((l) => l.id === 'hero')!, 'y', t, easeEval)).toBeCloseTo(groundY(d, 'hero', t, easeEval, loaded)!);
  });
});
