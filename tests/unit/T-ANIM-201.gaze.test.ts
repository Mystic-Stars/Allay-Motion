// T-ANIM-201：头看向目标——用引擎真正的骨架跑动画生成的代码，量脸朝哪。
import { describe, expect, it } from 'vitest';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { setGaze } from '../../apps/desktop/src/shared/animation/limbs';
import { retargetCreature } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';
import { playerRig, type PlayerRig } from './helpers/player-rig';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, ...more });
const ball = (props: object, more: object = {}) => ({ id: 'n', name: 'N', type: 'null', props, ...more });
const make = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('G', 'B'), duration: 4, layers });
const NOW = { target: 'n', delay: 0, body: 0 };

async function play(doc: AnimationDoc) {
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(doc, {}, undefined, { player: (async () => {
    const rig = playerRig();
    rigs.push(rig);
    return rig.handle;
  }) as never });
  return {
    face: (t: number, i = 0) => (run.instance.update(t), rigs[i]!.face()),
    /** 视线和“脸 → 目标”差几度 */
    off: (t: number, goal: readonly [number, number, number], i = 0) => {
      run.instance.update(t);
      const { at, to } = rigs[i]!.face();
      return (to.angleTo(new THREE.Vector3(...goal).sub(at)) * 180) / Math.PI;
    },
    palm: (t: number) => (run.instance.update(t), rigs[0]!.palm()),
    foot: (t: number) => (run.instance.update(t), rigs[0]!.foot()),
    block: (t: number) => (run.instance.update(t), run.drawn.find((d) => d.kind === 'block')!.matrix().toArray().slice(12, 15)),
  };
}
const turn = (a: InstanceType<typeof THREE.Vector3>, b: InstanceType<typeof THREE.Vector3>) => (a.angleTo(b) * 180) / Math.PI;

describe('T-ANIM-201 头看向目标', () => {
  it('脸正对目标：角色转着、缩放着、走着、挂在别的图层下面都一样；目标很近也准', async () => {
    const group = { id: 'g', name: 'G', type: 'group', props: { x: 200, rotY: 20, scale: 1.3 } };
    const run = await play(make([group, player({ rotY: 15, rotX: 8 }, { parent: 'g', action: 'walk', gaze: NOW }), ball({ x: 420, y: 190, z: 400 })]));
    for (const t of [0, 0.7, 2]) expect(run.off(t, [420, 190, 400]), `${t}`).toBeLessThan(1.5);
    const near = await play(make([player({}, { gaze: NOW }), ball({ x: 35, y: 90, z: 60 })]));
    expect(near.off(0, [35, 90, 60])).toBeLessThan(2);
  });

  it('强度从 0 到 1 平滑转过去，0 时和没写一样；手打的低头加在上面', async () => {
    const goal = ball({ x: 200, y: 100, z: 250 });
    const run = await play(make([player({ gaze: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } }, { gaze: NOW }), goal]));
    const plain = await play(make([player()]));
    expect(turn(run.face(0).to, plain.face(0).to)).toBeLessThan(1e-3);
    const offs = [0, 0.5, 1, 1.5, 2].map((t) => run.off(t, [200, 100, 250]));
    for (let i = 1; i < offs.length; i++) expect(offs[i]!).toBeLessThan(offs[i - 1]!);
    const nod = await play(make([player({ headX: 20 }, { gaze: NOW }), goal]));
    expect(nod.face(0).to.y).toBeLessThan((await play(make([player({}, { gaze: NOW }), goal]))).face(0).to.y - 0.2);
  });

  it('不超过限制；目标绕角色一圈时脸处处连续，在身后时朝前', async () => {
    const at = (a: number): [number, number, number] => [300 * Math.sin(a), 70, 300 * Math.cos(a)];
    const N = 180;
    const keys = (k: 0 | 2) => ({ keys: Array.from({ length: N + 1 }, (_, i) => ({ t: (4 * i) / N, v: at((2 * Math.PI * i) / N)[k] })) });
    const run = await play(make([player({}, { gaze: { ...NOW, limit: 60 } }), ball({ x: keys(0), y: 70, z: keys(2) })]));
    const seen = Array.from({ length: N + 1 }, (_, i) => run.face((4 * i) / N).to.clone());
    const yaw = seen.map((v) => (Math.atan2(v.x, v.z) * 180) / Math.PI);
    expect(Math.max(...yaw.map(Math.abs))).toBeLessThan(60.5);
    expect(Math.max(...yaw)).toBeGreaterThan(50);
    expect(Math.abs(yaw[N / 2]!)).toBeLessThan(2);
    for (let i = 1; i <= N; i++) expect(turn(seen[i]!, seen[i - 1]!), `${i}`).toBeLessThan(6);
  });

  it('目标突然跳走时头晚一点、软着跟上；任何顺序求值都一样', async () => {
    const jump = { keys: [{ t: 0, v: -150, ease: 'hold' }, { t: 1, v: 150 }] };
    const run = await play(make([player({}, { gaze: { target: 'n', body: 0, delay: 0.2 } }), ball({ x: jump, y: 70, z: 300 })]));
    const x = (t: number) => run.face(t).to.x;
    const times = Array.from({ length: 25 }, (_, i) => 1 + i / 60);
    const path = times.map(x);
    expect(path[1]!).toBeLessThan(-0.35);
    expect(x(1.2)).toBeLessThan(0.2);
    expect(x(1.2)).toBeGreaterThan(-0.2);
    expect(x(1.41)).toBeGreaterThan(0.35);
    const steps = path.slice(1).map((v, i) => v - path[i]!);
    expect(Math.min(...steps)).toBeGreaterThan(-1e-6);
    // 起步和停下都慢，中间快
    expect(steps[1]!).toBeLessThan(Math.max(...steps) / 2);
    expect(steps.at(-2)!).toBeLessThan(Math.max(...steps) / 2);
    for (const i of [20, 3, 11]) expect(x(times[i]!)).toBe(path[i]);
  });

  it('身体分担一部分：手里挂着的东西跟着身体转；看着自己手里的东西时只转头，东西不离手', async () => {
    const lamp = { id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', size: 20, parent: 'p', attach: 'rightHand', props: {} };
    const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
    const run = await play(make([player({}, { gaze: { target: 'n', delay: 0, body: 0.5 } }), ball({ x: 300, y: 70, z: 200 }), lamp]));
    const still = await play(make([player(), lamp]));
    expect(dist(run.palm(0), still.palm(0))).toBeGreaterThan(5);
    expect(dist(run.block(0), run.palm(0))).toBeLessThan(0.05);
    expect(run.off(0, [300, 70, 200])).toBeLessThan(2);
    const own = await play(make([player({ rightArmX: -80, rightArmY: -20 }, { gaze: { target: 'b', delay: 0, body: 0.5 } }), lamp]));
    expect(dist(own.block(0), own.palm(0))).toBeLessThan(0.05);
    expect(own.off(0, own.block(0) as [number, number, number])).toBeLessThan(12);
  });

  it('打开时头不动；关掉、删目标、换成没有头的生物、复制都收拾干净；没有头的不能写', async () => {
    const doc = make([player({ rotY: 30, headY: 5 }), ball({ x: 100 })]);
    const on = setGaze(doc, 'p', {}, 0, ease);
    if ('error' in on) throw new Error(on.error);
    const [a, b] = [await play(doc), await play(AnimationDocSchema.parse(on.doc))];
    expect(turn(a.face(0).to, b.face(0).to)).toBeLessThan(3);
    const at = setGaze(on.doc, 'p', { target: 'n', limit: 40 }, 0, ease);
    if ('error' in at) throw new Error(at.error);
    expect((at.doc.layers[0] as { gaze?: object }).gaze).toEqual({ target: 'n', limit: 40, body: 0.2, delay: 0.15 });
    expect(at.doc.layers[0]!.props).not.toHaveProperty('gazeX');
    const off = setGaze(at.doc, 'p', { on: false }, 0, ease);
    expect('doc' in off && off.doc.layers[0]).toEqual(doc.layers[0]);
    expect(removeLayer(at.doc, 'n')!.layers[0]).not.toHaveProperty('gaze');
    const twin = duplicateLayers(at.doc, ['p', 'n'], '2')!.doc.layers.filter((l) => l.type === 'player') as unknown as { gaze: { target: string } }[];
    expect(new Set(twin.map((l) => l.gaze.target)).size).toBe(2);
    expect(retargetCreature({ entity: 'minecraft:wolf', gaze: {} }, 'minecraft:slime')).not.toHaveProperty('gaze');
    expect(AnimationDocSchema.safeParse({ ...newAnimationDoc('A', 'B'), layers: [{ id: 's', name: 'S', type: 'entity', entity: 'minecraft:slime', props: {}, gaze: {} }] }).success).toBe(false);
  });
});
