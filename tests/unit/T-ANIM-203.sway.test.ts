// T-ANIM-203：披风和延迟跟随——用引擎真正的骨架跑动画生成的代码。
import { describe, expect, it } from 'vitest';
import type { ModelData } from '../../packages/assets/src';
import { createModelHandle } from '../../packages/engine/src/model-object';
import { capeLine } from '../../packages/engine/src/player-cape';
import { AnimationDocSchema, layerImage, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, THREE } from './helpers/anim-runtime';
import { playerRig, worldOf, type PlayerRig } from './helpers/player-rig';

const make = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('S', 'B'), duration: 10, layers });
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, cape: {}, ...more });
/** 每秒 speed 格，从 1 秒走到 3 秒 */
const dash = (speed: number) => ({ keys: [{ t: 1, v: 0 }, { t: 3, v: 200 * speed }] });

async function cape(props: object, more: object = {}) {
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(make([player(props, more)]), {}, undefined, { player: (async (_skin: unknown, opts?: { cape?: object }) => {
    // 引擎要拿到披风才会画
    expect(opts?.cape).toMatchObject({ color: '#A12722' });
    const rig = playerRig();
    rigs.push(rig);
    return rig.handle;
  }) as never });
  return (t: number) => (run.instance.update(t), rigs[0]!.pose().cape as { top: [number, number]; bottom: [number, number] });
}

const box = (y: number) => [[[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], [[-1, y, -1], [1, y, -1], [1, y, 1], [-1, y, 1]]].map((points) => ({ texture: -1, normals: points.map(() => [0, 1, 0]), points, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] }));
/** 一根竖着的头，下面挂着两截头发（往下各 8 像素） */
const hair = {
  format: 'free', bounds: { min: [-1, 0, -1], max: [1, 32, 1] },
  // 故意把下级排在上级前面
  bones: [{ name: 'tip', parent: 2, origin: [0, -8, 0] }, { name: 'head', parent: -1, origin: [0, 24, 0] }, { name: 'root', parent: 1, origin: [0, 0, 0] }].map((b) => ({ ...b, rotation: [0, 0, 0], visible: true })),
  parts: [[0, -8], [1, 8], [2, -8]].map(([bone, y]) => ({ bone, origin: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], faces: box(y!) })),
  textures: [], animations: [],
} as unknown as ModelData;

async function strands(props: object, bones: object[]) {
  const doc = make([{ id: 'm', name: 'M', type: 'model', model: '0'.repeat(64), size: 160, props }, ...bones.map((b, i) => ({ id: `b${i}`, name: 'B', type: 'bone', parent: 'm', props: {}, ...b }))]);
  let handle: Awaited<ReturnType<typeof createModelHandle>> = null;
  const run = await runAnimation(doc, {}, undefined, { model: async (id: string) => (handle = await createModelHandle({ model: async () => ({ data: hair, images: [] }), placeholderTexture: () => new THREE.Texture() } as never, id, false, () => undefined, () => undefined)) } as never);
  /** 骨骼的末端离轴心往哪边（舞台坐标，单位向量）*/
  return (t: number, name: string) => {
    run.instance.update(t);
    const m = worldOf(handle!.object.getObjectByName(name)!);
    return new THREE.Vector3(0, -8, 0).applyMatrix4(m).sub(new THREE.Vector3().setFromMatrixPosition(m)).normalize();
  };
}

describe('T-ANIM-203 披风和延迟跟随', () => {
  it('披风：站着垂着；往前跑飘起来，越快越高，停下以后荡一下再落回去', async () => {
    const run = await cape({ z: dash(5) });
    expect(run(0.9).bottom[0]).toBeCloseTo(run(9).bottom[0], 3);
    expect(run(0.9).bottom[0]).toBeLessThan(8);
    expect(run(2.5).bottom[0]).toBeGreaterThan(30);
    expect(run(2.5).bottom[0]).toBeLessThan(60);
    // 上面跟得紧、下面拖得久，所以是弯的
    expect(run(2.5).bottom[0]).toBeGreaterThan(run(2.5).top[0] + 5);
    const slow = await cape({ z: dash(2) });
    expect(slow(2.5).bottom[0]).toBeLessThan(run(2.5).bottom[0] - 10);
    expect(run(3.15).bottom[0]).toBeGreaterThan(15);
    expect(run(5.5).bottom[0]).toBeLessThan(8);
    // 往后退时贴着后背
    expect((await cape({ z: dash(-5) }))(2.5).bottom[0]).toBeLessThan(8);
  });

  it('披风：掉下来往上翻，往旁边走往反方向歪，原地奔跑也飘，角色往后仰时垂着；处处连续', async () => {
    expect((await cape({ y: dash(-12) }))(2.5).bottom[0]).toBeGreaterThan(90);
    expect((await cape({ x: dash(4) }))(2.5).bottom[1]).toBeLessThan(-15);
    const walk = (await cape({}, { action: 'walk' }))(5).bottom[0];
    const jog = (await cape({}, { action: 'run' }))(5).bottom[0];
    expect(walk).toBeGreaterThan(15);
    expect(jog).toBeGreaterThan(walk);
    // 绕 x 转 −40° 是往后仰
    expect((await cape({ rotX: -40 }))(0).top[0]).toBeGreaterThan(35);
    const wild = await cape({ z: { keys: [{ t: 0, v: 0, ease: 'quadInOut' }, { t: 1, v: 900, ease: 'quadInOut' }, { t: 2, v: 0 }] }, y: { keys: [{ t: 0.5, v: 0, ease: 'quadInOut' }, { t: 1.2, v: 400, ease: 'quadInOut' }, { t: 2, v: 0 }] }, rotY: { keys: [{ t: 0, v: 0 }, { t: 2, v: 720 }] } });
    const path = Array.from({ length: 361 }, (_, i) => wild(i / 120));
    for (let i = 1; i < path.length; i++) for (const k of ['top', 'bottom'] as const) for (const j of [0, 1] as const) expect(Math.abs(path[i]![k][j] - path[i - 1]![k][j]), `${i}`).toBeLessThan(12);
    for (const i of [300, 10, 150]) expect(wild(i / 120)).toEqual(path[i]);
  });

  it('剪接（一下子跳很远）不甩：跳完和一直站在那里一样', async () => {
    const cut = await cape({ x: { keys: [{ t: 0, v: 0, ease: 'hold' }, { t: 1, v: 3000 }] } });
    expect(Math.abs(cut(1.02).bottom[1])).toBeLessThan(1);
    expect(cut(1.02).bottom[0]).toBeLessThan(8);
  });

  it('披风的形状：长度不变，平放时水平，往旁边歪时往角色左边', () => {
    for (const pose of [{ top: [0, 0], bottom: [0, 0] }, { top: [20, 10], bottom: [120, -30] }] as const) {
      const line = capeLine(pose);
      const length = line.slice(1).reduce((s, p, i) => s + Math.hypot(...p.at.map((v, k) => v - line[i]!.at[k]!)), 0);
      expect(length).toBeCloseTo(16, 5);
    }
    expect(capeLine({ top: [90, 0] }).at(-1)!.at[1]).toBeCloseTo(0, 5);
    expect(capeLine({ top: [90, 0] }).at(-1)!.at[2]).toBeCloseTo(16, 5);
    expect(capeLine({ top: [0, 45] }).at(-1)!.at[0]).toBeGreaterThan(10);
  });

  it('骨骼：头发落后、过头、停住，下级跟着上级再加自己的；上级骨骼的关键帧也算；乱序一样', async () => {
    const sway = [{ bone: 'root', sway: { lag: 0.12, bounce: 0.7 } }, { bone: 'tip', sway: { lag: 0.16, bounce: 0.7 } }];
    const run = await strands({ x: { keys: [{ t: 1, v: 0 }, { t: 2, v: 500 }] } }, sway);
    expect(run(0.5, 'root').y).toBeCloseTo(-1, 6);
    expect(run(1.7, 'root').x).toBeLessThan(-0.3);
    expect(run(1.7, 'tip').x).toBeLessThan(run(1.7, 'root').x - 0.1);
    const after = Array.from({ length: 60 }, (_, i) => run(2 + i / 30, 'root').x);
    expect(Math.max(...after)).toBeGreaterThan(0.02);
    expect(Math.abs(run(6, 'tip').x)).toBeLessThan(1e-3);
    for (const i of [40, 2, 21]) expect(run(2 + i / 30, 'root').x).toBe(after[i]);
    // 头自己转：头发在头的坐标里晚一点跟上
    const head = { bone: 'head', props: { rotZ: { keys: [{ t: 1, v: 0 }, { t: 1.3, v: 60 }] } } };
    const [stiff, loose] = [await strands({}, [head]), await strands({}, [head, ...sway])];
    expect(stiff(1.3, 'root').angleTo(loose(1.3, 'root'))).toBeGreaterThan(0.2);
    expect(stiff(6, 'root').angleTo(loose(6, 'root'))).toBeLessThan(1e-3);
  });

  it('hang：拿着它的怎么转都垂着；角色的部件也能晃；没写的姿势里什么都没有', async () => {
    const hung = await strands({ rotZ: 70 }, [{ bone: 'root', sway: { hang: 1 } }]);
    expect(hung(0, 'root').y).toBeCloseTo(-1, 4);
    const rigs: PlayerRig[] = [];
    const run = await runAnimation(make([player({ z: dash(5) }, { cape: undefined, sway: { rightArm: {} } }), player({}, { id: 'q', cape: undefined })]), {}, undefined, { player: (async () => {
      const rig = playerRig();
      rigs.push(rig);
      return rig.handle;
    }) as never });
    run.instance.update(2.5);
    const swings = rigs.map((r) => r.pose().swing?.rightArm);
    // 手往后甩：绕 +x 转
    expect(swings[0]![0]).toBeGreaterThan(15);
    expect(rigs[1]!.pose()).not.toHaveProperty('swing');
    expect(rigs[1]!.pose()).not.toHaveProperty('cape');
  });

  it('没有的部件不能写；披风的本机图片和图片图层走同一条路', () => {
    const ok = (layer: object) => AnimationDocSchema.safeParse({ ...newAnimationDoc('A', 'B'), layers: [{ id: 'a', name: 'A', props: {}, ...layer }] }).success;
    expect(ok({ type: 'entity', entity: 'minecraft:wolf', sway: { tail: {} } })).toBe(true);
    expect(ok({ type: 'player', sway: { tail: {} } })).toBe(false);
    const doc = make([player({}, { cape: { texture: 'minecraft:block/stone' } }), player({}, { id: 'q', cape: undefined }), { id: 'i', name: 'I', type: 'image', image: 'minecraft:block/dirt', props: {} }]);
    expect(doc.layers.map((l) => layerImage(l)?.get())).toEqual(['minecraft:block/stone', undefined, 'minecraft:block/dirt']);
  });
});
