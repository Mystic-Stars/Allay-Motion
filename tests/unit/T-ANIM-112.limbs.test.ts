// T-ANIM-112：手脚够到目标——用引擎真正的角色和模型骨骼（自制的贴图和形状）跑动画生成的代码，量手掌、脚底的位置。
import { describe, expect, it } from 'vitest';
import type { ModelData } from '../../packages/assets/src';
import { createModelHandle } from '../../packages/engine/src/model-object';
import { addLimbBends } from '../../packages/engine/src/limb-bend';
import { createPlayerModel } from '../../packages/engine/src/player-model';
import { sampleTrack, type EaseEval, type ResolvedTrack } from '../../apps/desktop/src/shared/animation/edit';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { holdLimb, limbAt, plantFeet, releaseLimb, setBoneAim, setLimb, type LimbResult } from '../../apps/desktop/src/shared/animation/limbs';
import { exposeAsParam } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import type { Limb } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, PROP_DEFAULTS, type AnimationDoc, type AnimProp } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

type Vec = [number, number, number];
const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, ...more });
const make = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('L', 'B'), duration: 4, layers });
const ok = (r: LimbResult): AnimationDoc => {
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};
const val = (doc: AnimationDoc, id: string, prop: AnimProp, t: number) => sampleTrack(doc.layers.find((l) => l.id === id)!.props[prop] as ResolvedTrack | undefined, PROP_DEFAULTS[prop], t, ease);
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const PARTS = { rightHand: 'rightArm', leftHand: 'leftArm', rightFoot: 'rightLeg', leftFoot: 'leftLeg' } as const;

/** 沿上级一层层乘：角色的根自己写 matrix，不走 updateWorldMatrix */
function worldOf(object: InstanceType<typeof THREE.Object3D>) {
  const m = new THREE.Matrix4();
  for (let o: typeof object | null = object; o; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    m.premultiply(o.matrix);
  }
  return m;
}

/** 跑一份动画，返回某一刻手掌、脚底在舞台上的位置，和肘、膝弯没弯 */
async function play(doc: AnimationDoc) {
  const rigs: { at(limb: Limb): Vec; pose(): number[] }[] = [];
  const run = await runAnimation(doc, {}, undefined, {
    player: (async () => {
      const model = createPlayerModel(new THREE.Texture());
      // 肢体本体最下面一圈顶点（切开以后再记）
      const bend = addLimbBends(model.parts, model.object);
      const ends = Object.fromEntries(Object.entries(PARTS).map(([limb, part]) => {
        const mesh = model.parts[part].children.find((o) => 'geometry' in o) as InstanceType<typeof THREE.Mesh>;
        const P = mesh.geometry.getAttribute('position');
        // 本体的末端，不是外层皮肤：手臂 10、腿 12 像素
        const low = part.endsWith('Arm') ? 10 : 12;
        return [limb, { mesh, idx: Array.from({ length: P.count }, (_, i) => i).filter((i) => Math.abs(P.getY(i) - low) < 1e-4) }];
      }));
      rigs.push({
        at: (limb) => {
          const { mesh, idx } = ends[limb]!;
          const sum = new THREE.Vector3();
          for (const i of idx) sum.add(new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i));
          return sum.divideScalar(idx.length).applyMatrix4(worldOf(mesh)).toArray();
        },
        pose: () => Object.values(PARTS).flatMap((part) => [...model.parts[part].quaternion.toArray(), model.parts[part].position.y]),
      });
      return { object: model.object, setPose: (p: Parameters<typeof model.setPose>[0]) => { model.setPose(p); bend(p.bends, p.reach); }, idleArms: () => ({ rightArm: [0, 0, 0], leftArm: [0, 0, 0] }) };
    }) as never,
  });
  return { at: (t: number, limb: Limb, i = 0) => (run.instance.update(t), rigs[i]!.at(limb)), pose: (t: number) => (run.instance.update(t), rigs[0]!.pose()) };
}

describe('T-ANIM-112 手脚够到目标', () => {
  it('四肢都落在目标点上，角色转着、缩放着、挂在别的图层下面也一样；够不着时伸直指过去', async () => {
    const goals: Record<Limb, Vec> = { rightHand: [-50, 50, 40], leftHand: [20, 40, 45], rightFoot: [-10, -60, 30], leftFoot: [15, -70, -20] };
    const props = Object.fromEntries(Object.entries(goals).flatMap(([limb, g]) => g.map((v, i) => [`${limb}Goal${'XYZ'[i]}`, v])));
    const group = { id: 'g', name: 'G', type: 'group', props: { x: 300, y: -50, rotY: 30, rotZ: 20, scale: 1.4 } };
    const run = await play(make([group, player({ ...props, rotY: 25, rotX: 10, scale: 1.1, rightArmX: -40, leftArmZ: -20, rightLegX: -30, rightElbow: 30 }, { parent: 'g', ik: { rightHand: {}, leftHand: {}, rightFoot: {}, leftFoot: {} } })]));
    const world = new THREE.Matrix4().compose(new THREE.Vector3(300, -50, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 6, Math.PI / 9, 'YXZ')), new THREE.Vector3(1.4, 1.4, 1.4));
    for (const [limb, g] of Object.entries(goals)) expect(dist(run.at(0, limb as Limb), new THREE.Vector3(...g).applyMatrix4(world).toArray()), limb).toBeLessThan(0.05);
    // 往前很远：手臂伸直朝着它
    const far = await play(make([player({ rightHandGoalZ: 1000, rightHandGoalY: 44, rightHandGoalX: -29 }, { ik: { rightHand: {} } })]));
    const hand = far.at(0, 'rightHand');
    expect(hand[2]).toBeGreaterThan(55);
    expect(hand[2]).toBeLessThan(65);
  });

  it('强度在手打的姿势和目标之间混合；弯曲朝向绕着连线转，手不离开目标', async () => {
    const base = { rightArmX: -20, rightHandGoalX: -30, rightHandGoalY: 60, rightHandGoalZ: 45 };
    const run = await play(make([player({ ...base, rightHandIk: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } }, { ik: { rightHand: {} } })]));
    const plain = await play(make([player(base)]));
    expect(dist(run.at(0, 'rightHand'), plain.at(0, 'rightHand'))).toBeLessThan(1e-3);
    const goal: Vec = [-30, 60, 45];
    const away = [0, 0.5, 1, 1.5, 2].map((t) => dist(run.at(t, 'rightHand'), goal));
    for (let i = 1; i < away.length; i++) expect(away[i]!).toBeLessThan(away[i - 1]!);
    expect(away.at(-1)).toBeLessThan(0.05);
    const turned = await play(make([player({ ...base, rightHandPole: { keys: [{ t: 0, v: 0 }, { t: 1, v: 90 }] } }, { ik: { rightHand: {} } })]));
    expect(dist(turned.at(1, 'rightHand'), goal)).toBeLessThan(0.05);
    expect(dist(turned.pose(0), turned.pose(1))).toBeGreaterThan(0.1);
  });

  it('目标图层排在后面、自己在动、还隐藏着，手也跟着它；任何顺序求值都一样', async () => {
    const doc = make([
      player({ rightHandGoalY: 5 }, { ik: { rightHand: { target: 'n' } } }),
      { id: 'n', name: 'N', type: 'null', hidden: true, props: { x: { keys: [{ t: 0, v: -50 }, { t: 2, v: 0 }] }, y: 50, z: 40 } },
    ]);
    const run = await play(doc);
    const poses = [0, 1, 2].map((t) => run.pose(t));
    for (const t of [0, 1, 2]) expect(dist(run.at(t, 'rightHand'), [-50 + 25 * t, 55, 40]), `${t}`).toBeLessThan(0.05);
    for (const t of [2, 0, 1]) expect(run.pose(t)).toEqual(poses[t]);
  });

  it('没有写 ik 的手脚：有目标属性也不起作用，姿势和原来一样', async () => {
    const a = await play(make([player({ rightArmX: -30, leftKnee: 40 })]));
    const b = await play(make([player({ rightArmX: -30, leftKnee: 40, rightHandGoalX: 99 })]));
    expect(b.pose(1)).toEqual(a.pose(1));
  });

  it('打开时目标就在手脚现在的位置，画面不跳；按住以后角色走开手脚留在原地，松开后回到姿势', async () => {
    const doc = make([player({ x: { keys: [{ t: 1, v: 0 }, { t: 3, v: 40 }] }, rotY: 20, rightArmX: -60, rightElbow: 50, leftArmZ: -30, rightLegX: -20, rightKnee: 30 })]);
    const plain = await play(doc);
    for (const limb of Object.keys(PARTS) as Limb[]) {
      expect(dist(limbAt(resolveDoc(doc).layers[0]!, limb, 2, ease), plain.at(2, limb)), limb).toBeLessThan(1.5);
      const on = await play(ok(setLimb(doc, 'p', limb, { on: true }, 0, ease)));
      expect(dist(on.at(0, limb), plain.at(0, limb)), limb).toBeLessThan(1.5);
    }
    const held = ok(holdLimb(doc, 'p', 'rightHand', 1, 2.5, ease));
    const run = await play(held);
    for (const t of [1.2, 1.8, 2.5]) expect(dist(run.at(t, 'rightHand'), run.at(1, 'rightHand')), `${t}`).toBeLessThan(0.1);
    for (const t of [0, 0.8, 3]) expect(dist(run.at(t, 'rightHand'), plain.at(t, 'rightHand')), `${t}`).toBeLessThan(1e-3);
    // 按到最后，再在 2 秒松开；接着在已经按着的时候再按，更早的画面不动
    const open = ok(holdLimb(doc, 'p', 'rightHand', 1, undefined, ease));
    const let2 = await play(ok(releaseLimb(open, 'p', 'rightHand', 2, ease)));
    expect(dist(let2.at(1.9, 'rightHand'), run.at(1, 'rightHand'))).toBeLessThan(0.1);
    expect(dist(let2.at(2.5, 'rightHand'), plain.at(2.5, 'rightHand'))).toBeLessThan(1e-3);
    const twice = await play(ok(holdLimb(open, 'p', 'rightHand', 2, undefined, ease)));
    for (const t of [0.5, 0.95, 1.5, 3.5]) expect(dist(twice.at(t, 'rightHand'), (await play(open)).at(t, 'rightHand')), `${t}`).toBeLessThan(0.1);
  });

  it('走路踩实：每只脚一半左右的时间贴着地不动，没有跳变；倒着走、斜着走也一样', async () => {
    for (const [name, props] of Object.entries({
      forward: { z: { keys: [{ t: 0, v: 0 }, { t: 4, v: 500 }] } },
      back: { z: { keys: [{ t: 0, v: 0 }, { t: 4, v: -400 }] } },
      turned: { rotY: 90, x: { keys: [{ t: 0, v: 0, ease: 'quadInOut' }, { t: 4, v: 480 }] }, y: 30 },
    })) {
      const base = make([player(props, { action: 'walk', speed: 1.4 })]);
      const doc = ok(plantFeet(base, 'p', {}, ease));
      expect(doc.layers[0]).toMatchObject({ ik: { rightFoot: {}, leftFoot: {}, settle: true } });
      const run = await play(doc);
      const ground = -100 + ((props as { y?: number }).y ?? 0);
      for (const limb of ['rightFoot', 'leftFoot'] as const) {
        const path = Array.from({ length: 241 }, (_, i) => run.at(i / 60, limb));
        let still = 0;
        for (let i = 1; i < path.length; i++) {
          const step = dist(path[i]!, path[i - 1]!);
          expect(step, `${name} ${limb} ${i}`).toBeLessThan(25);
          if (step < 0.05) {
            still++;
            expect(Math.abs(path[i]![1] - ground), `${name} ${limb} ${i}`).toBeLessThan(0.5);
          }
          expect(path[i]![1]).toBeGreaterThan(ground - 0.5);
        }
        expect(still / 240, `${name} ${limb}`).toBeGreaterThan(0.3);
      }
    }
  });

  it('T-ANIM-152 分轴缩放、挤压拉伸过的角色：开、按住时手脚不跳，目标够得到，走路踩在拉伸后的地面上', async () => {
    const shape = { scaleX: 1.5, scaleY: 0.8, scaleZ: 1.2, stretch: 1.3 };
    const doc = make([player({ ...shape, rotY: 25, rotZ: 10, rightArmX: -60, rightElbow: 50, leftArmZ: -30, rightLegX: -20, rightKnee: 30 })]);
    const plain = await play(doc);
    for (const limb of Object.keys(PARTS) as Limb[]) {
      expect(dist(limbAt(resolveDoc(doc).layers[0]!, limb, 0, ease), plain.at(0, limb)), limb).toBeLessThan(2);
      const on = await play(ok(setLimb(doc, 'p', limb, { on: true }, 0, ease)));
      expect(dist(on.at(0, limb), plain.at(0, limb)), limb).toBeLessThan(2);
    }
    const aimed = await play(make([player({ ...shape, rightHandGoalX: -60, rightHandGoalY: 50, rightHandGoalZ: 40 }, { ik: { rightHand: {} } })]));
    expect(dist(aimed.at(0, 'rightHand'), [-60, 50, 40])).toBeLessThan(0.05);

    const walk = await play(ok(plantFeet(make([player({ ...shape, z: { keys: [{ t: 0, v: 0 }, { t: 4, v: 500 }] } }, { action: 'walk', speed: 1.4 })]), 'p', {}, ease)));
    const ground = -100 * shape.scaleY * shape.stretch;
    for (const limb of ['rightFoot', 'leftFoot'] as const) {
      const path = Array.from({ length: 121 }, (_, i) => walk.at(i / 30, limb));
      const still = path.filter((p, i) => i > 0 && dist(p, path[i - 1]!) < 0.05);
      expect(still.length / 120, limb).toBeGreaterThan(0.25);
      for (const p of still) expect(Math.abs(p[1] - ground), limb).toBeLessThan(0.5);
    }
  });

  it('只踩一段：前后照原来的步态；不走、不动、链接着、锁定时给出原因', async () => {
    const walk = { z: { keys: [{ t: 0, v: 0 }, { t: 4, v: 400 }] } };
    const base = make([player(walk, { action: 'walk' })]);
    const run = await play(ok(plantFeet(base, 'p', { from: 1, to: 2.5 }, ease)));
    const plain = await play(base);
    for (const t of [0.2, 0.8, 2.7, 3.6]) expect(dist(run.at(t, 'leftFoot'), plain.at(t, 'leftFoot')), `${t}`).toBeLessThan(1e-3);
    expect(plantFeet(make([player(walk)]), 'p', {}, ease)).toEqual({ error: 'gait' });
    expect(plantFeet(make([player({}, { action: 'walk' })]), 'p', {}, ease)).toEqual({ error: 'still' });
    expect(holdLimb(make([player({}, { locked: true })]), 'p', 'leftHand', 0, 1, ease)).toEqual({ error: 'locked' });
    expect(setLimb(make([{ id: 'c', name: 'C', type: 'entity', entity: 'minecraft:cow', props: {} }]), 'c', 'leftHand', { on: true }, 0, ease)).toEqual({ error: 'layer' });
    expect(setLimb(base, 'p', 'leftHand', { target: 'nope' }, 0, ease)).toEqual({ error: 'target' });
  });

  it('引用跟着图层走：一起复制时换成新的，删掉目标时去掉；不合格的目标不收', () => {
    const doc = ok(setLimb(make([player({ rightArmX: -60 })]), 'p', 'rightHand', { create: 'Goal' }, 0, ease));
    const target = doc.layers[1]!.id;
    expect(doc.layers[0]).toMatchObject({ ik: { rightHand: { target } } });
    const copy = duplicateLayers(doc, ['p', target], ' 2')!;
    const aims = copy.doc.layers.flatMap((l) => (l.type === 'player' ? [l.ik?.rightHand?.target] : []));
    expect(new Set(aims).size).toBe(2);
    expect(AnimationDocSchema.safeParse(copy.doc).success).toBe(true);
    expect(removeLayer(doc, target)!.layers[0]).not.toHaveProperty('ik');
    const off = ok(setLimb(doc, 'p', 'rightHand', { on: false }, 0, ease));
    expect(off.layers[0]).not.toHaveProperty('ik');
    const bad = (ik: object, more: object[] = []) => AnimationDocSchema.safeParse({ ...doc, layers: [player({}, { ik }), ...more] }).success;
    expect(bad({ rightHand: { target: 'p' } })).toBe(false);
    expect(bad({ rightHand: { target: 'nope' } })).toBe(false);
    expect(bad({ rightHand: { target: 'a' } }, [{ id: 'g', name: 'G', type: 'group', composite: true, props: {} }, { id: 'a', name: 'A', type: 'null', parent: 'g', props: {} }])).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...doc, layers: [{ id: 'c', name: 'C', type: 'entity', entity: 'minecraft:cow', props: {}, ik: { leftFoot: {} } }] }).success).toBe(false);
  });

  it('模型的骨骼：下段末端够到目标，上段跟着弯；没有上一层的骨骼时不动并说明', async () => {
    const face = (y: number) => ({ texture: -1, normals: [[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]], points: [[-1, y, -1], [1, y, -1], [1, y, 1], [-1, y, 1]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    const part = (bone: number) => ({ bone, origin: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], faces: [face(0), face(-8)] });
    const data = {
      format: 'free',
      bones: [{ name: 'thigh', parent: -1, origin: [2, 16, 0], rotation: [0, 0, 0], visible: true }, { name: 'shin', parent: 0, origin: [0, -8, 0], rotation: [0, 0, 0], visible: true }],
      parts: [part(0), part(1)], textures: [], animations: [], bounds: { min: [-1, 0, -1], max: [3, 16, 1] },
    } as unknown as ModelData;
    const object: { current?: InstanceType<typeof THREE.Object3D> } = {};
    const warnings: string[] = [];
    const doc = (props: object, ik: object = {}, bone = 'shin') => make([
      { id: 'm', name: 'M', type: 'model', model: `${'0'.repeat(64)}`, size: 160, props: { x: 10, rotY: 40 } },
      { id: 'b', name: 'B', type: 'bone', parent: 'm', bone, ik, props },
    ]);
    const play = async (d: AnimationDoc) => {
      const run = await runAnimation(d, {}, undefined, { model: (async (id: string) => {
        const handle = await createModelHandle({ model: async () => ({ data, images: [] }), placeholderTexture: () => new THREE.Texture() } as never, id, false, (m) => warnings.push(m), () => undefined);
        object.current = handle!.object;
        return handle;
      }) as never });
      return (t: number, tip: Vec = [0, -8, 0]) => {
        run.instance.update(t);
        const shin = object.current!.getObjectByName('shin')!;
        return new THREE.Vector3(...tip).applyMatrix4(worldOf(shin)).toArray() as Vec;
      };
    };
    const rest = (await play(doc({ ik: 0 })))(0);
    const goal: Vec = [rest[0] + 20, rest[1] + 50, rest[2] + 10];
    const props = { goalX: goal[0], goalY: goal[1], goalZ: goal[2] };
    expect(dist((await play(doc(props)))(0), goal)).toBeLessThan(0.05);
    expect(dist((await play(doc({ ...props, ik: 0 })))(0), rest)).toBeLessThan(1e-3);
    // 自定末端：方向同骨骼图层的 X、Y、Z
    expect(dist((await play(doc(props, { tip: [1, -6, 0] })))(0, [-1, -6, 0]), goal)).toBeLessThan(0.05);
    // 膝盖往前（模型的正面）弯
    await (await play(doc({ goalX: rest[0], goalY: rest[1] + 60, goalZ: rest[2] })))(0);
    const knee = new THREE.Vector3().setFromMatrixPosition(worldOf(object.current!.getObjectByName('shin')!));
    const front = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), (40 * Math.PI) / 180);
    expect(knee.sub(new THREE.Vector3(...rest)).dot(front)).toBeGreaterThan(10);
    expect(warnings).toEqual([]);
    await (await play(doc(props, {}, 'thigh')))(0);
    expect(warnings).toHaveLength(1);
    // 打开时目标点就在给的末端上；固定的点和新建的空对象都一样
    const bare = make([{ id: 'm', name: 'M', type: 'model', model: `${'0'.repeat(64)}`, size: 160, props: { x: 10 } }, { id: 'b', name: 'B', type: 'bone', parent: 'm', bone: 'shin', props: {} }]);
    expect(ok(setBoneAim(bare, 'b', { on: true, point: [1.234, 2, 3] })).layers[1]!.props).toMatchObject({ goalX: 1.23, goalY: 2, goalZ: 3 });
    expect(ok(setBoneAim(bare, 'b', { create: 'Goal', point: [1, 2, 3] })).layers[2]!.props).toMatchObject({ x: 1, y: 2, z: 3 });
    expect(ok(setBoneAim(bare, 'b', { on: true })).layers[1]!.props).toMatchObject({ goalX: 10, goalY: 0, goalZ: 0 });
    const made = ok(setBoneAim(doc({}), 'b', { create: 'Goal' }));
    expect(made.layers.find((l) => l.id === 'b')).toMatchObject({ ik: { target: made.layers.at(-1)!.id } });
    expect(ok(setBoneAim(made, 'b', { on: false })).layers.find((l) => l.id === 'b')).not.toHaveProperty('ik');
    expect(val(made, 'b', 'ik', 0)).toBe(1);
    // 没写过的强度暴露为参数时，默认值和检查器里看到的一样
    expect(exposeAsParam(made, { kind: 'prop', layer: 'b', prop: 'ik' }, 'Reach', 'reach')!.doc.params).toMatchObject([{ type: 'number', default: 1 }]);
  });
});
