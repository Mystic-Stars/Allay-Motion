// T-ANIM-206：角色表演和脚本（docs/animation-editor.md 第 15 节）——同样的动作写在脚本里和打成关键帧，画面一样。
import { describe, expect, it } from 'vitest';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { withOnion } from '../../apps/desktop/src/shared/animation/onion';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';
import { playerRig, type PlayerRig } from './helpers/player-rig';

const D = 4;
type Moves = Record<string, Record<string, [number, number]>>;
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, ...more });
const block = (props: object = {}, more: object = {}) => ({ id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', size: 20, props, ...more });
const make = (layers: object[], extra: object = {}): AnimationDoc => AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: D, layers, ...extra });

/** 每个属性从 a 匀速走到 b：一份打成关键帧，一份写成脚本 */
function both(layers: { id: string; props: object }[], moves: Moves, extra: object = {}) {
  const keyed = make(layers.map((l) => ({ ...l, props: { ...l.props, ...Object.fromEntries(Object.entries(moves[l.id] ?? {}).map(([p, [a, b]]) => [p, { keys: [{ t: 0, v: a, ease: 'linear' }, { t: D, v: b }] }])) } })), extra);
  const lines = Object.entries(moves).flatMap(([id, props]) => Object.entries(props).map(([p, [a, b]]) => `layer('${id}').${p} = ${a} + (${b} - ${a}) * t / ${D};`));
  return [keyed, make(layers, { ...extra, script: { code: `onFrame((t) => { ${lines.join(' ')} });` } })] as const;
}
async function play(doc: AnimationDoc) {
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(doc, {}, animationTemplateCode(doc), { player: (async () => (rigs.push(playerRig()), rigs.at(-1)!.handle)) as never });
  return (t: number) => {
    run.instance.update(t);
    return { poses: rigs.map((r) => r.pose()), palms: rigs.map((r) => r.palm()), blocks: run.drawn.filter((d) => d.kind === 'block').map((d) => d.matrix().toArray()) };
  };
}
/** 数字差一点点不算 */
function near(a: unknown, b: unknown, path = ''): void {
  if (typeof a === 'number' && typeof b === 'number') expect(Math.abs(a - b), `${path}: ${a} ${b}`).toBeLessThan(1e-3);
  else if (a !== null && typeof a === 'object' && b !== null && typeof b === 'object') {
    expect(Object.keys(b), path).toEqual(Object.keys(a));
    for (const k of Object.keys(a)) near((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
  } else expect(b, path).toEqual(a);
}
async function same(docs: readonly [AnimationDoc, AnimationDoc]) {
  const [keyed, scripted] = [await play(docs[0]), await play(docs[1])];
  const seen = [1.3, 3.1, 0.4].map((t) => [t, keyed(t)] as const).map(([t, want]) => (near(want, scripted(t), `${t}`), structuredClone(want)));
  // 真的在动，不是两边都没动
  expect(JSON.stringify(seen[0])).not.toBe(JSON.stringify(seen[1]));
}

describe('T-ANIM-206 角色表演写在脚本里', () => {
  it('受伤、倒下、表情', async () => {
    await same(both([player({}, { expression: {} })], { p: { hurt: [0, 1], fall: [0, 1], mouthOpen: [0, 1], eyeX: [-1, 1] } }));
  });

  it('叠加层的强度', async () => {
    await same(both([player({}, { overlays: [{ name: 'O', slot: 1, at: 0, length: 4, tracks: { rightArmX: [{ t: 0, v: -90 }], rightElbow: [{ t: 0, v: 40 }] } }] })], { p: { overlay1: [0, 1] } }));
  });

  it('看向目标：目标由脚本移动，头晚一点跟上', async () => {
    await same(both([player({}, { gaze: { target: 'b', delay: 0.3 } }), block({ z: 200 })], { b: { x: [-200, 200] }, p: { gaze: [0.2, 1], gazeY: [0, 40] } }));
  });

  it('挂在手上的跟着脚本摆的手；披风、头的延迟跟随看的是脚本以前的位置', async () => {
    await same(both([player({}, { cape: {}, sway: { head: {} } }), block({}, { parent: 'p', attach: 'rightHand' })], { p: { x: [-300, 300], rightArmX: [0, -120] }, b: { y: [0, 30] } }));
  });

  it('手脚够脚本移动的目标', async () => {
    await same(both([player({}, { ik: { rightHand: { target: 'b' } } }), block({ y: 50, z: 40 })], { b: { x: [-50, 0] }, p: { rightHandGoalY: [0, 10] } }));
  });

  it('开头几帧要看以前的位置时，脚本拿到的时刻不会是负的', async () => {
    const at = await play(make([player({}, { cape: {} })], { script: { code: `onFrame((t) => { layer('p').x = Math.sqrt(t) * 100; });` } }));
    expect(at(0).poses[0]).toHaveProperty('cape');
  });

  it('镜头对准挂在手上的东西：脚本摆的手算在内，乱序取帧一样', async () => {
    const doc = make([player({}, {}), block({}, { parent: 'p', attach: 'rightHand' })], { camera: { type: 'perspective', fov: 40 }, script: { code: `onFrame((t) => { layer('p').rightArmX = -40 * t; layer('p').x = 50 * t; camera.lookAt(layer('b')); });` } });
    const rig = playerRig();
    const run = await runAnimation(doc, {}, undefined, { player: (async () => rig.handle) as never });
    const aim = (t: number) => {
      run.instance.update(t);
      const cam = run.cameras.at(-1)!;
      cam.updateMatrixWorld(true);
      const at = run.drawn.find((d) => d.kind === 'block')!.matrix().toArray().slice(12, 15);
      const e = cam.matrixWorld.elements;
      const to = at.map((v, i) => v - e[12 + i]!);
      const len = Math.hypot(...to);
      return -(to[0]! * e[8]! + to[1]! * e[9]! + to[2]! * e[10]!) / len;
    };
    for (const t of [2, 0.5, 3, 0.5]) expect(aim(t), `${t}`).toBeGreaterThan(0.99999);
  });

  it('洋葱皮的残影照脚本那一刻的样子；脚本按名字找图层时看不见残影', async () => {
    const posed = { rightArmX: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: -60, ease: 'linear' }, { t: 4, v: -120 }] } };
    const doc = make([player(posed)], { script: { code: `onFrame((t) => { layer('P').leftArmX = 10 * t; });` } });
    const shown = withOnion(doc, 'p', { before: 1, after: 1 }, { limit: 8 });
    expect(shown.layers).toHaveLength(3);
    const { poses } = (await play(shown))(2);
    expect(poses.map((p) => Math.round((p.parts!.leftArm as { x: number }).x)).sort((a, b) => a - b)).toEqual([0, 20, 40]);
  });
});
