// T-ANIM-ONION：洋葱皮——只改交给预览的文档；残影停在前后的关键姿势上，跟着播放头换，本尊的画面不受影响。
import { describe, expect, it } from 'vitest';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { placeClip } from '../../apps/desktop/src/shared/animation/clips';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { poseTimes, withOnion } from '../../apps/desktop/src/shared/animation/onion';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const make = (props: object, more: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('O', 'B'), duration: 5, layers: [{ id: 'back', name: 'B', type: 'rect', width: 10, height: 10, color: '#ffffff' }, { id: 'p', name: 'P', type: 'player', size: 100, action: 'still', props }], ...more });
const keyed = make({ x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }, { t: 2, v: 200 }, { t: 3, v: 300 }, { t: 4, v: 400 }] }, headX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 10 }, { t: 2, v: 20 }, { t: 3, v: 30 }, { t: 4, v: 40 }] } });
const both = { before: 2, after: 2 };
const room = { limit: 14 };

/** 每个画出来的角色：低头几度、在哪里、多不透明 */
async function roles(doc: AnimationDoc) {
  const seen: { head: number; object: InstanceType<typeof THREE.Object3D> }[] = [];
  const player = (async () => {
    const one = { head: NaN, object: new THREE.Object3D() };
    seen.push(one);
    return { object: one.object, setPose: (p: { parts: { head: { x: number } } }) => (one.head = p.parts.head.x), idleArms: () => ({ rightArm: {}, leftArm: {} }) };
  }) as never;
  const run = await runAnimation(doc, {}, animationTemplateCode(doc).replaceAll('ctx.ease.from(', 'globalThis.__onionEase('), { player });
  return async (t: number) => {
    run.instance.update(t);
    await (run.instance as unknown as { pending?(): Promise<void> | null }).pending?.();
    run.instance.update(t);
    return seen.filter((s) => s.object.parent!.parent!.visible).map((s) => {
      s.object.updateWorldMatrix(true, false);
      return { head: Math.round(s.head * 100) / 100, x: Math.round(new THREE.Vector3().setFromMatrixPosition(s.object.matrixWorld).x * 100) / 100 };
    }).sort((a, b) => a.x - b.x);
  };
}
(globalThis as Record<string, unknown>).__onionEase = ease;

describe('T-ANIM-ONION 洋葱皮', () => {
  it('前后各两个关键姿势，身体的位置也是那一刻的；跟着播放头换，倒着拖一样', async () => {
    const at = await roles(withOnion(keyed, 'p', both, room));
    const shot = (...v: number[]) => v.map((x) => ({ head: x / 10, x }));
    expect(await at(1.5)).toEqual(shot(0, 100, 150, 200, 300));
    // 正停在一个姿势上：它自己不算
    expect(await at(2)).toEqual(shot(0, 100, 200, 300, 400));
    expect(await at(3.5)).toEqual(shot(200, 300, 350, 400));
    expect(await at(0)).toEqual(shot(0, 100, 200));
    expect(await at(1.5)).toEqual(shot(0, 100, 150, 200, 300));
  });

  it('走路片段挤在一起的键并成一个姿势', () => {
    const r = placeClip(make({}), 'p', 'walk', { at: 0, repeat: 3, fadeIn: 0, fadeOut: 0 }, ease);
    if ('error' in r) throw new Error(r.error);
    const times = poseTimes(AnimationDocSchema.parse(r.doc), 'p');
    expect(times.length).toBeGreaterThan(8);
    expect(times.length).toBeLessThan(27);
    expect(times.every((t, i) => i === 0 || t - times[i - 1]! >= 0.12)).toBe(true);
  });

  it('不该画的时候文档原样：没选、不是角色、没有动作、隐藏着；合成份数不够时先去掉远的', () => {
    for (const id of [null, 'back', 'none']) expect(withOnion(keyed, id, both, room)).toBe(keyed);
    const still = make({ headX: 5 });
    expect(withOnion(still, 'p', both, room)).toBe(still);
    expect(withOnion(keyed, 'p', { before: 0, after: 0 }, room)).toBe(keyed);
    expect(withOnion(keyed, 'p', both, { limit: 1 })).toBe(keyed);
    const few = withOnion(keyed, 'p', both, { limit: 3 }).layers as unknown as { id: string; ghost?: { step: number } }[];
    expect(few.map((l) => l.ghost?.step ?? l.id)).toEqual(['back', -1, 1, 'p']);
  });

  it('残影不是合法的工程内容，存不进工程', () => {
    expect(AnimationDocSchema.safeParse(withOnion(keyed, 'p', both, room)).success).toBe(false);
  });
});
