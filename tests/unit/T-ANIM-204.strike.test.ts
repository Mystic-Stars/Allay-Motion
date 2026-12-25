// T-ANIM-204：受击变红和倒下——引擎真正的骨架，和按钮写的关键帧。
import { describe, expect, it } from 'vitest';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { strike } from '../../apps/desktop/src/shared/animation/limbs';
import { FALLS } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';
import { playerRig, worldOf, type PlayerRig } from './helpers/player-rig';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const make = (props: object = {}, more: object = {}, layers: object[] = []) => AnimationDocSchema.parse({ ...newAnimationDoc('H', 'B'), duration: 6, layers: [{ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props, ...more }, ...layers] });

async function play(doc: AnimationDoc) {
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(doc, {}, undefined, { player: (async () => {
    const rig = playerRig();
    rigs.push(rig);
    return rig.handle;
  }) as never });
  const at = (t: number) => (run.instance.update(t), rigs[0]!);
  return {
    pose: (t: number) => at(t).pose(),
    face: (t: number) => at(t).face(),
    palm: (t: number) => at(t).palm(),
    block: () => run.drawn.find((d) => d.kind === 'block')!.matrix().toArray().slice(12, 15),
    /** 本体（不含外套层）最低的一点有多高 */
    low: (t: number) => {
      let y = Infinity;
      at(t).handle.object.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = worldOf(o);
        const p = (o as InstanceType<typeof THREE.Mesh>).geometry.getAttribute('position');
        for (let i = 0; i < Math.min(24, p.count); i++) y = Math.min(y, new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m).y);
      });
      return y;
    },
  };
}

describe('T-ANIM-204 受击变红和倒下', () => {
  it('四个方向都躺平，贴着原来脚踩的地，不陷进去；挂在手上的跟着', async () => {
    const ground = (await play(make())).low(0);
    for (const fallTo of FALLS) {
      const run = await play(make({ rotY: 30, fall: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } }, { fallTo }, [{ id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', size: 10, parent: 'p', attach: 'rightHand', props: {} }]));
      expect(run.low(0), fallTo).toBeCloseTo(ground, 1);
      expect(Math.abs(run.low(1) - ground), fallTo).toBeLessThan(6);
      for (const t of [0.25, 0.5, 0.75]) expect(run.low(t) - ground, `${fallTo} ${t}`).toBeGreaterThan(-12);
      const head = run.face(1).at;
      expect(head.y - ground, fallTo).toBeLessThan(60);
      const palm = run.palm(1);
      expect(Math.hypot(...run.block().map((v, i) => v - palm[i]!)), fallTo).toBeLessThan(0.05);
    }
    // 往后倒：脸朝天；往前倒：脸朝地
    expect((await play(make({ fall: 1 }, { fallTo: 'back' }))).face(0).to.y).toBeGreaterThan(0.99);
    expect((await play(make({ fall: 1 }, { fallTo: 'front' }))).face(0).to.y).toBeLessThan(-0.99);
    // 角色自己的右边是画面的左边
    expect((await play(make({ fall: 1 }))).face(0).at.x).toBeLessThan(-50);
  });

  it('没写时姿势里什么都没有；数值夹住', async () => {
    const plain = (await play(make())).pose(0);
    expect(plain).not.toHaveProperty('hurt');
    expect(plain).not.toHaveProperty('fall');
    expect((await play(make({ hurt: 3 }))).pose(0).hurt).toBe(1);
  });

  it('按钮：受击红半秒后退掉，死亡加速倒下、弹一下、一直躺着；别处的关键帧不动', () => {
    const doc = make({ hurt: { keys: [{ t: 0, v: 0.5 }, { t: 0.5, v: 0 }] }, x: 40 });
    const value = (d: AnimationDoc, p: 'hurt' | 'fall', t: number) => propValue(d.layers[0]! as never, p, t, ease);
    const hit = strike(doc, 'p', 'hit', 2, ease);
    if ('error' in hit) throw new Error(hit.error);
    const a = AnimationDocSchema.parse(hit.doc);
    expect([0, 0.25, 1, 1.99, 2.1, 2.3, 2.6].map((t) => Math.round(value(a, 'hurt', t) * 100) / 100)).toEqual([0.5, 0.25, 0, 0, 1, 1, 0]);
    expect(a.layers[0]!.props.x).toBe(40);
    expect(a.layers[0]!.props).not.toHaveProperty('fall');
    const dead = strike(a, 'p', 'death', 4, ease);
    if ('error' in dead) throw new Error(dead.error);
    const b = AnimationDocSchema.parse(dead.doc);
    expect([3.9, 4.3, 4.55, 4.65, 5, 6].map((t) => Math.round(value(b, 'fall', t) * 100) / 100)).toEqual([0, expect.closeTo(0.27, 1), 1, 0.94, 1, 1]);
    expect(value(b, 'hurt', 2.1)).toBe(1);
    expect(value(b, 'hurt', 5.9)).toBe(1);
    // 从 0 秒开始也行，生物也行；锁定的、不是角色的不行
    expect('doc' in strike(doc, 'p', 'death', 0, ease)).toBe(true);
    expect(strike(make({}, { locked: true }), 'p', 'hit', 0, ease)).toEqual({ error: 'locked' });
    expect(strike(make({}, {}, [{ id: 'n', name: 'N', type: 'null', props: {} }]), 'n', 'hit', 0, ease)).toEqual({ error: 'layer' });
  });
});
