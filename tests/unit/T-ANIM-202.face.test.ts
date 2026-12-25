// T-ANIM-202：表情——小方块怎么拼（引擎的纯函数），和动画每一刻写进姿势的数值。
import { describe, expect, it } from 'vitest';
import { FACE_DEFAULTS, faceQuads, type FaceQuad } from '../../packages/engine/src/player-face';
import { EXPRESSIONS, FACE_PROPS, FACE_RECTS } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';
import { playerRig, type PlayerRig } from './helpers/player-rig';

const bare = { brows: false } as const;
const area = (qs: FaceQuad[]) => qs.reduce((s, q) => s + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
const of = (qs: FaceQuad[], ink: string) => qs.filter((q) => q.ink === ink);
const overlap = (a: FaceQuad, b: FaceQuad) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

async function play(more: object, layers: object[] = []) {
  const doc = AnimationDocSchema.parse({ ...newAnimationDoc('F', 'B'), duration: 60, layers: [{ id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props: {}, ...more }, ...layers] });
  const rigs: PlayerRig[] = [];
  const run = await runAnimation(doc, {}, undefined, { player: (async () => {
    const rig = playerRig();
    rigs.push(rig);
    return rig.handle;
  }) as never });
  return (t: number, i = 0) => (run.instance.update(t), rigs[i]!.pose());
}

describe('T-ANIM-202 表情', () => {
  it('不做表情时一块也不画，只多出眉毛；默认位置两边一致', () => {
    expect(faceQuads(bare, {})).toEqual([]);
    expect(new Set(faceQuads({}, {}).map((q) => q.ink))).toEqual(new Set(['brow']));
    expect(FACE_DEFAULTS).toEqual(FACE_RECTS);
  });

  it('眼珠挪开时眼白补上、不出眼眶；方块互不重叠，任何位置和大小都在脸上', () => {
    const right = faceQuads(bare, { eyeX: -1 }).filter((q) => q.x1 <= 4);
    expect(of(right, 'iris')).toMatchObject([{ x0: 1, x1: 2 }]);
    expect(area(of(right, 'white'))).toBeCloseTo(1);
    for (const face of [{}, { rightEye: [0, 7, 1, 1], leftEye: [6, 0, 2, 3], mouth: [0, 7, 8, 1] }, { rightEye: [0, 3, 3, 2], leftEye: [5, 3, 3, 2], colors: { white: '#FFFFFF', iris: '#112233' } }] as const)
      for (const look of [-1, -0.3, 0, 0.6, 1])
        for (const pose of [{ ...EXPRESSIONS.laugh, eyeX: look, eyeY: -look }, { ...EXPRESSIONS.angry, mouthOpen: Math.abs(look) }, { ...EXPRESSIONS.sad, lidLeft: 1, eyeX: look }]) {
          const quads = faceQuads(face, pose);
          for (const q of quads) expect(Math.min(q.x0, q.y0, 8 - q.x1, 8 - q.y1)).toBeGreaterThanOrEqual(0);
          // 眉毛可以压在眼睛上缘以外的地方，单独比；其余同一层的方块互不重叠
          const eyes = quads.filter((q) => ['white', 'iris', 'lid', 'lash'].includes(q.ink));
          eyes.forEach((a, i) => eyes.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBeLessThan(1e-6)));
          const mouth = quads.filter((q) => ['mouth', 'teeth', 'tongue'].includes(q.ink));
          mouth.forEach((a, i) => mouth.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBeLessThan(1e-6)));
          expect(quads.length).toBeLessThanOrEqual(64);
        }
  });

  it('闭眼盖满整只眼睛；张嘴越来越大，中间没有跳变', () => {
    const shut = faceQuads(bare, { lidRight: 1 });
    expect(area(shut)).toBeCloseTo(2);
    expect(of(shut, 'iris')).toEqual([]);
    const mouth = (pose: object) => faceQuads(bare, pose).filter((q) => q.ink !== 'cheek');
    const sizes = Array.from({ length: 101 }, (_, i) => area(mouth({ mouthOpen: i / 100 })));
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]!).toBeGreaterThanOrEqual(sizes[i - 1]! - 1e-9);
      expect(sizes[i]! - sizes[i - 1]!).toBeLessThan(0.12);
    }
    const ys = (smile: number) => mouth({ smile }).map((q) => q.y0);
    expect(ys(1)[0]!).toBeLessThan(ys(1)[2]!);
    expect(ys(-1)[0]!).toBeGreaterThan(ys(-1)[2]!);
  });

  it('张嘴、抿嘴、笑的时候，皮肤上原来的嘴一点不露；刚开始动时不突然盖上', () => {
    const [mx, my, mw, mh] = FACE_DEFAULTS.mouth;
    const covered = (pose: object) => faceQuads({ brows: false }, pose).reduce((sum, q) => sum + Math.max(0, Math.min(q.x1, mx + mw) - Math.max(q.x0, mx)) * Math.max(0, Math.min(q.y1, my + mh) - Math.max(q.y0, my)), 0);
    for (const pose of [{ mouthOpen: 0.2 }, { mouthOpen: 0.25, mouthWide: -0.9 }, { mouthWide: -1 }, { smile: 1 }, { smile: -1 }, { mouthOpen: 1, mouthWide: 1 }]) expect(covered(pose), JSON.stringify(pose)).toBeCloseTo(mw * mh, 6);
    expect(covered({ smile: 0.002 })).toBeLessThan(0.05 * mw * mh);
  });

  it('自动眨眼：平均间隔对、每次都闭严，乱序一样；两个角色不同步，种子一样就同步', async () => {
    const at = await play({ expression: { blink: { every: 3 } } }, [{ id: 'q', name: 'Q', type: 'player', size: 100, props: {}, expression: { blink: { every: 3 } } }]);
    const times = Array.from({ length: 60 * 60 }, (_, i) => i / 60);
    const shut = (i: number) => times.map((t) => at(t, i).face!.lidLeft!);
    const a = shut(0);
    const starts = a.filter((v, i) => v > 0 && !(a[i - 1]! > 0)).length;
    expect(starts).toBeGreaterThanOrEqual(19);
    expect(starts).toBeLessThanOrEqual(32);
    expect(Math.max(...a)).toBeGreaterThan(0.95);
    expect(a.filter((v) => v > 0).length / a.length).toBeLessThan(0.15);
    expect(shut(1)).not.toEqual(a);
    for (const i of [2000, 3, 777]) expect(at(times[i]!).face!.lidLeft).toBe(a[i]);
    const [x, y] = [await play({ expression: { blink: { every: 3, seed: 5 } } }), await play({ id: 'z', expression: { blink: { every: 3, seed: 5 } } })];
    expect(times.slice(0, 600).map((t) => x(t).face!.lidLeft)).toEqual(times.slice(0, 600).map((t) => y(t).face!.lidLeft));
  });

  it('关键帧写进姿势；没写 expression 时姿势里没有表情；看向目标时眼睛先到', async () => {
    const at = await play({ expression: {}, props: { mouthOpen: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }, smile: 0.4 } });
    expect(at(0.5).face).toMatchObject({ mouthOpen: 0.5, smile: 0.4, lidLeft: 0 });
    expect(Object.keys(at(0).face!).sort()).toEqual([...FACE_PROPS].sort());
    expect((await play({ props: { smile: 1 } }))(0)).not.toHaveProperty('face');
    const jump = { x: { keys: [{ t: 0, v: 0, ease: 'hold' }, { t: 1, v: 300 }] }, y: 70, z: 300 };
    const look = await play({ expression: {}, gaze: { target: 'n', body: 0, delay: 0.2, limit: 90 } }, [{ id: 'n', name: 'N', type: 'null', props: jump }]);
    expect(Math.abs(look(0.9).face!.eyeX!)).toBeLessThan(0.02);
    expect(look(1.05).face!.eyeX!).toBeGreaterThan(0.8);
    expect(look(1.8).face!.eyeX!).toBeLessThan(0.25);
  });

  it('只有玩家能写；方框要在脸里面', () => {
    const ok = (layer: object) => AnimationDocSchema.safeParse({ ...newAnimationDoc('A', 'B'), layers: [{ id: 'a', name: 'A', props: {}, ...layer }] }).success;
    expect(ok({ type: 'player', expression: { rightEye: [0, 3, 3, 2], blink: {} } })).toBe(true);
    expect(ok({ type: 'player', expression: { mouth: [6, 6, 3, 1] } })).toBe(false);
    expect(ok({ type: 'entity', entity: 'minecraft:zombie', props: { smile: 1 } })).toBe(false);
  });
});
