// T-ANIM-205：动作叠加层、看向目标、表情、披风、挂在手上的东西同时开——先后次序只有一种，谁都不盖掉谁。
import { describe, expect, it } from 'vitest';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';
import { playerRig, type PlayerRig } from './helpers/player-rig';

const NOD = 25;
/** 边走边挥手点头（叠加层，1 秒起半秒内叠上），一直看着旁边的灯，戴披风，手里拿着方块 */
async function play(more: object = {}, props: object = {}) {
  const doc = AnimationDocSchema.parse({ ...newAnimationDoc('T', 'B'), duration: 6, layers: [
    { id: 'box', name: 'B', type: 'block', block: 'minecraft:stone', size: 10, parent: 'p', attach: 'rightHand', props: {} },
    { id: 'p', name: 'P', type: 'player', size: 100, action: 'walk',
      expression: {}, gaze: { target: 'lamp', body: 0, limit: 90 }, cape: {},
      overlays: [{ slot: 1, name: 'wave', at: 1, length: 4, tracks: { headX: [{ t: 0, v: NOD }], rightArmX: [{ t: 0, v: -150 }], rightElbow: [{ t: 0, v: 40 }] } }],
      props: { x: { keys: [{ t: 0, v: 0 }, { t: 6, v: 900 }] }, rotY: 90, smile: 0.5, overlay1: { keys: [{ t: 1, v: 0 }, { t: 1.5, v: 1 }] }, ...props }, ...more },
    { id: 'lamp', name: 'L', type: 'null', parent: 'p', props: { x: 200, y: 80, z: 300 } },
  ] });
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(doc, {}, undefined, { player: (async () => {
    const rig = playerRig();
    rigs.push(rig);
    return rig.handle;
  }) as never });
  return (t: number) => {
    run.instance.update(t);
    const [rig, block] = [rigs[0]!, run.drawn.find((d) => d.kind === 'block')!];
    return { pose: rig.pose(), palm: rig.palm(), box: block.matrix().toArray().slice(12, 15) };
  };
}
const TIMES = [0, 0.7, 1.2, 2, 3.3, 4.1];

describe('T-ANIM-205 叠加层、看向、表情、披风同时开', () => {
  it('先叠动作，再看向：点头加在看向上面，手臂听叠加层的，表情和披风不受影响', async () => {
    const all = await play();
    const still = await play({ overlays: undefined }, { overlay1: 1 });
    const away = await play({}, { gaze: 0 });
    for (const t of TIMES) {
      const w = Math.min(1, Math.max(0, (t - 1) / 0.5));
      const [a, b, c] = [all(t).pose, still(t).pose, away(t).pose];
      // 看向转出来的角度一样，叠加层的点头整个留着
      expect(a.parts!.head!.x! - b.parts!.head!.x!, `${t}`).toBeCloseTo(NOD * w, 4);
      expect(a.parts!.head!.y!).toBeCloseTo(b.parts!.head!.y!, 4);
      expect(Math.abs(a.parts!.head!.y!)).toBeGreaterThan(20);
      // 不看向时只剩叠加层
      expect(c.parts!.head!.x!).toBeCloseTo(NOD * w, 4);
      expect(a.parts!.rightArm!.x!).toBeCloseTo(c.parts!.rightArm!.x!, 6);
      if (w === 1) expect(a.parts!.rightArm!.x!).toBeCloseTo(-150, 4);
      expect(a.bends!.rightElbow!).toBeCloseTo(40 * w, 4);
      expect(a.face!.smile).toBe(0.5);
      expect(a.face).toEqual(b.face);
      expect(a.cape).toEqual(b.cape);
      expect(a.cape!.top![0]).toBeGreaterThan(0);
    }
  });

  it('手里的东西跟着叠好的手臂，任何顺序求值都一样', async () => {
    const all = await play();
    const first = TIMES.map(all);
    for (const { palm, box } of first) expect(Math.hypot(...palm.map((v, i) => v - box[i]!))).toBeLessThan(0.05);
    for (const i of [4, 1, 5, 0, 3, 2]) expect(all(TIMES[i]!)).toEqual(first[i]);
  });
});
