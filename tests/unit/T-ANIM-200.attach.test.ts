// T-ANIM-200：图层挂在角色的部位、模型的骨骼上——用引擎真正的骨架（自制的贴图和形状）跑动画生成的代码。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ModelData } from '../../packages/assets/src';
import { createAnchors } from '../../packages/engine/src/anchor';
import { addLimbBends } from '../../packages/engine/src/limb-bend';
import { createModelHandle } from '../../packages/engine/src/model-object';
import { createPlayerModel } from '../../packages/engine/src/player-model';
import { attachLayer, hostsFor, type AttachOptions } from '../../apps/desktop/src/shared/animation/attach';
import { updateLayer } from '../../apps/desktop/src/renderer/features/animation/commands-edit';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { duplicateLayers, groupLayers, removeLayer, setParent, ungroup } from '../../apps/desktop/src/shared/animation/layers';
import { SOCKETS, socketsOf } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, ...more });
const block = (props: object = {}, more: object = {}) => ({ id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', size: 20, props, ...more });
const make = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: 4, layers });
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
type Matrix = InstanceType<typeof THREE.Matrix4>;

function worldOf(object: InstanceType<typeof THREE.Object3D>): Matrix {
  const m = new THREE.Matrix4();
  for (let o: typeof object | null = object; o; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    m.premultiply(o.matrix);
  }
  return m;
}

/** 跑一份动画：方块的世界矩阵、右手掌在舞台上的位置（直接量几何，不经过 anchor）、部位矩阵 */
async function play(doc: AnimationDoc, roles: object = {}) {
  const palms: (() => number[])[] = [];
  const run = await runAnimation(doc, {}, undefined, {
    player: (async () => {
      const model = createPlayerModel(new THREE.Texture());
      const anchor = createAnchors(model.object, Object.entries(model.parts), true);
      const bend = addLimbBends(model.parts, model.object);
      const mesh = model.parts.rightArm.children.find((o) => 'geometry' in o) as InstanceType<typeof THREE.Mesh>;
      const P = mesh.geometry.getAttribute('position');
      const ends = Array.from({ length: P.count }, (_, i) => i).filter((i) => Math.abs(P.getY(i) - 10) < 1e-4);
      palms.push(() => {
        const sum = new THREE.Vector3();
        for (const i of ends) sum.add(new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i));
        return sum.divideScalar(ends.length).applyMatrix4(worldOf(mesh)).toArray();
      });
      return { object: model.object, anchor, setPose: (p: Parameters<typeof model.setPose>[0]) => { model.setPose(p); bend(p.bends, p.reach); }, idleArms: () => ({ rightArm: [0, 0, 0], leftArm: [0, 0, 0] }) };
    }) as never,
    ...roles,
  });
  const ats = { block: () => run.drawn.find((d) => d.kind === 'block')!.matrix(), palm: (i = 0) => palms[i]!() };
  const anchors: ((part: string) => Matrix | null)[] = [];
  run.scene.traverse((o) => {
    if (typeof o.userData.anchor === 'function') anchors.push(o.userData.anchor as never);
  });
  return {
    run,
    block: (t: number) => (run.instance.update(t), ats.block().toArray()),
    palm: (t: number, i = 0) => (run.instance.update(t), ats.palm(i)),
    anchor: (t: number, part: string, i = 0) => (run.instance.update(t), anchors[i]!(part)!.toArray()),
  };
}
const center = (m: readonly number[]) => m.slice(12, 15);
const near = (a: readonly number[], b: readonly number[], e = 0.02) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${i}: ${v} ${b[i]}`).toBeLessThan(e));
const attach = (doc: AnimationDoc, opts: Partial<AttachOptions> & Pick<AttachOptions, 'to' | 't'>, id = 'b') => {
  const r = attachLayer(doc, id, opts, ease);
  if ('error' in r) throw new Error(r.error);
  return { doc: AnimationDocSchema.parse(r.doc), id: r.id };
};

const busy = { x: { keys: [{ t: 0, v: -100 }, { t: 4, v: 200 }] }, rotY: 35, scale: 1.3, rightArmX: { keys: [{ t: 0, v: -20 }, { t: 4, v: -110 }] }, rightElbow: 60 };

describe('T-ANIM-200 挂在部位上', () => {
  it('跟着手掌走：摆臂、弯肘、步态、角色自己的移动和缩放都算在内，任何顺序求值都一样', async () => {
    const run = await play(make([player(busy, { action: 'walk', speed: 1 }), block({}, { parent: 'p', attach: 'rightHand' })]));
    const times = [0, 0.4, 1.1, 2.7, 3.9];
    const seen = times.map((t) => run.block(t));
    times.forEach((t, i) => expect(dist(center(seen[i]!), run.palm(t)), `${t}`).toBeLessThan(0.05));
    expect(dist(center(seen[0]!), center(seen[4]!))).toBeGreaterThan(100);
    for (const i of [3, 0, 4, 2, 1]) expect(run.block(times[i]!)).toEqual(seen[i]);
    // 大小只随角色的缩放，不随角色的每格大小
    expect(new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().fromArray(seen[0]!)).x).toBeCloseTo(20 * 1.3, 3);
  });

  it('站直时方向和角色一样；手够目标时挂着的也到目标上，目标排在后面也行', async () => {
    const still = await play(make([player(), block({}, { parent: 'p', attach: 'head' })]));
    near(still.block(0).slice(0, 12), [20, 0, 0, 0, 0, 20, 0, 0, 0, 0, 20, 0], 1e-3);
    const reach = await play(make([
      player({ rightHandGoalY: 5 }, { ik: { rightHand: { target: 'n' } } }), block({}, { parent: 'p', attach: 'rightHand' }),
      { id: 'n', name: 'N', type: 'null', props: { x: { keys: [{ t: 0, v: -50 }, { t: 2, v: 0 }] }, y: 50, z: 40 } },
    ]));
    for (const t of [2, 0, 1]) near(center(reach.block(t)), [-50 + 25 * t, 55, 40], 0.06);
  });

  it('双手握：剑挂在右手，左手够剑；左手的目标不会让剑动', async () => {
    const arms = { rightArmX: -70, rightElbow: 30 };
    const two = await play(make([player({ ...arms, leftHandGoalY: 3 }, { ik: { leftHand: { target: 'b' } } }), block({}, { parent: 'p', attach: 'rightHand' })]));
    const one = await play(make([player(arms), block({}, { parent: 'p', attach: 'rightHand' })]));
    near(two.block(1), one.block(1), 1e-6);
  });

  it('挂上、换部位、取下，那一刻画面一点不动；有关键帧的整条一起改', async () => {
    const doc = make([{ id: 'g', name: 'G', type: 'group', props: { x: 40, rotZ: 15 } }, player(busy, { parent: 'g' }), block({ x: { keys: [{ t: 0, v: 0 }, { t: 3, v: 90 }] }, y: 20, z: 30, rotX: 20, rotY: -140, scale: 0.8 })]);
    const t = 1.5;
    const before = await play(doc);
    const was = before.block(t);
    const on = attach(doc, { to: 'p', part: 'rightHand', t, socket: before.anchor(t, 'rightHand') }).doc;
    const held = await play(on);
    near(held.block(t), was);
    expect(on.layers[2]).toMatchObject({ parent: 'p', attach: 'rightHand' });
    const head = attach(on, { to: 'p', part: 'head', t, socket: held.anchor(t, 'head'), measured: { b: { socket: held.anchor(t, 'rightHand') } } }).doc;
    const worn = await play(head);
    near(worn.block(t), was);
    const off = attach(head, { to: null, t, measured: { b: { socket: worn.anchor(t, 'head') } } }).doc;
    expect(off.layers[2]!.attach).toBeUndefined();
    expect(off.layers[2]!.parent).toBe('g');
    near((await play(off)).block(t), was);
  });

  it('只改播放头以后：前一段原样，后一段从那一刻起跟着手；贴上时归零', async () => {
    const doc = make([player(busy), block({ x: 10, y: -30 })]);
    const run = await play(doc);
    const cut = attach(doc, { to: 'p', part: 'rightHand', t: 2, socket: run.anchor(2, 'rightHand'), split: { suffix: '2', duration: 4 } });
    expect(cut.doc.layers.map((l) => [l.id, l.from, l.to, l.attach])).toEqual([['p', undefined, undefined, undefined], ['b', undefined, 2, undefined], [cut.id, 2, undefined, 'rightHand']]);
    const snapped = attach(doc, { to: 'p', part: 'rightHand', t: 2, snap: true }).doc;
    const on = await play(snapped);
    for (const t of [0, 3]) near(center(on.block(t)), on.palm(t), 0.05);
  });

  it('量不出部位、锁着、链接着、挂到自己下面或别的合成里都拒绝，说清原因', () => {
    const doc = make([player(), block({}, { links: { x: { source: 'p', prop: 'x' } } }), { id: 'c', name: 'C', type: 'group', composite: true, props: {} }, player({}, { id: 'q', parent: 'c' })]);
    const socket = new THREE.Matrix4().makeTranslation(5, 6, 7).toArray();
    const fails = (o: AttachOptions, id = 'b') => attachLayer(doc, id, o, ease);
    expect(fails({ to: 'p', part: 'rightHand', t: 0 })).toEqual({ error: 'unready' });
    expect(fails({ to: 'p', part: 'rightHand', t: 0, socket })).toEqual({ error: 'linked' });
    expect(fails({ to: 'p', part: 'tail', t: 0, socket })).toEqual({ error: 'part' });
    expect(fails({ to: 'q', part: 'head', t: 0, socket })).toEqual({ error: 'host' });
    expect(fails({ to: 'p', part: 'head', t: 0, socket }, 'p')).toEqual({ error: 'host' });
    expect(fails({ to: null, t: 0 })).toEqual({ error: 'layer' });
    expect(hostsFor(doc, 'b').map((l) => l.id)).toEqual(['p']);
  });

  it('格式：父级要是角色或模型、部位要真有；换父级、删角色、换生物、成组、复制时跟着处理', () => {
    const bad = (layers: object[]) => AnimationDocSchema.safeParse({ ...newAnimationDoc('A', 'B'), layers }).success;
    expect(bad([block({}, { attach: 'head' })])).toBe(false);
    expect(bad([player(), block({}, { parent: 'p', attach: 'tail' })])).toBe(false);
    expect(bad([{ id: 'g', name: 'G', type: 'group', props: {} }, block({}, { parent: 'g', attach: 'head' })])).toBe(false);
    const wolf = { id: 'w', name: 'W', type: 'entity', entity: 'minecraft:wolf', size: 100, action: 'still', props: {} };
    const doc = make([wolf, block({}, { parent: 'w', attach: 'tail' }), block({}, { id: 'c', parent: 'w', attach: 'tail' }), player()]);
    expect(setParent(doc, 'b', 'p')!.layers[1]!.attach).toBeUndefined();
    expect(setParent(doc, 'b', 'w')!.layers[1]!.attach).toBe('tail');
    expect(removeLayer(doc, 'w')!.layers.every((l) => l.attach === undefined)).toBe(true);
    const cow = updateLayer(doc, 'w', { entity: 'minecraft:zombie' })!;
    expect(cow.layers[1]!.attach).toBeUndefined();
    expect(AnimationDocSchema.safeParse(cow).success).toBe(true);
    const grouped = groupLayers(doc, ['b', 'c'], 'G')!;
    expect(grouped.doc.layers.find((l) => l.id === grouped.id)).toMatchObject({ parent: 'w', attach: 'tail' });
    const back = ungroup(AnimationDocSchema.parse(grouped.doc), grouped.id)!;
    expect(back.layers.filter((l) => l.attach === 'tail').map((l) => l.id)).toEqual(['b', 'c']);
    const twin = duplicateLayers(doc, ['w'], '2')!;
    expect(AnimationDocSchema.parse(twin.doc).layers.filter((l) => l.attach === 'tail')).toHaveLength(4);
  });

  it('运行时抄的部位表和 roles.ts 一致', () => {
    const own = /const SOCKETS = (\{.*?\});/.exec(readFileSync(new URL('../../apps/desktop/src/shared/animation/runtime.template.js', import.meta.url), 'utf8'))![1]!;
    expect(new Function(`return ${own}`)()).toEqual(SOCKETS);
    expect(socketsOf({ type: 'player' } as never)).toEqual(['head', 'body', 'rightHand', 'leftHand', 'rightFoot', 'leftFoot']);
  });

  it('挂在模型的骨骼上：跟着骨骼图层转，放大也跟着', async () => {
    const face = { texture: -1, normals: [[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]], points: [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] };
    const part = (bone: number) => ({ bone, origin: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], faces: [face] });
    const data = {
      format: 'free', bounds: { min: [-1, 0, -1], max: [17, 16, 1] },
      bones: [{ name: 'arm', parent: -1, origin: [0, 16, 0], rotation: [0, 0, 0], visible: true }, { name: 'hand', parent: 0, origin: [16, 0, 0], rotation: [0, 0, 0], visible: true }],
      parts: [part(0), part(1)], textures: [], animations: [],
    } as unknown as ModelData;
    const doc = make([
      { id: 'm', name: 'M', type: 'model', model: '0'.repeat(64), size: 160, props: { x: 10 } }, { id: 'j', name: 'J', type: 'bone', parent: 'm', bone: 'arm', props: { rotZ: { keys: [{ t: 0, v: 0 }, { t: 2, v: 90 }] } } },
      block({}, { parent: 'm', attach: 'hand' }),
    ]);
    const run = await play(doc, { model: async (id: string) => createModelHandle({ model: async () => ({ data, images: [] }), placeholderTexture: () => new THREE.Texture() } as never, id, false, () => undefined, () => undefined) });
    const [a, b] = [center(run.block(0)), center(run.block(2))];
    const local = (v: number[]) => [v[0]! - 10, v[1]!];
    // 肩在 (0, 160)，手离肩 160：抬 90° 从右边转到上面
    expect(dist(local(b), local(a))).toBeCloseTo(160 * Math.SQRT2, 1);
    expect(Math.abs(run.block(2)[0]!)).toBeLessThan(1e-3);
  });
});
