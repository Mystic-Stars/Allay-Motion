// T-ANIM-FACE：移动时朝前进方向转身（docs/animation-editor.md 6.21.1）——Worker 和编辑器算出同样的朝向，和取帧的顺序无关。
import { describe, expect, it } from 'vitest';
import { facingYaw } from '../../apps/desktop/src/shared/animation/facing';
import { limbAt, plantFeet } from '../../apps/desktop/src/shared/animation/limbs';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { layerFrames, layerPlanes } from '../../apps/desktop/src/shared/animation/stage-geometry';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const keys = (...list: [number, number, string?][]) => ({ keys: list.map(([t, v, e]) => ({ t, v, ...(e && { ease: e }) })) });
const walker = (props: object, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 100, action: 'walk', face: {}, props, ...more });
const make = (layers: object[], more: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('L', 'B'), duration: 4, layers, ...more });
const yaws = (doc: ReturnType<typeof make>, times: readonly number[]) => {
  const l = resolveDoc(doc).layers.find((x) => x.id === 'p')!;
  return times.map((t) => facingYaw(l, t, ease, resolveDoc(doc)));
};
/** 往右走一秒，停一秒，再往里走一秒 */
const corner = { x: keys([0, 0], [1, 400]), z: keys([2, 0], [3, -400]) };

/** Worker 里角色正面在水平面上的方向（度） */
async function played(doc: ReturnType<typeof make>, times: readonly number[]) {
  const roots: InstanceType<typeof THREE.Object3D>[] = [];
  const run = await runAnimation(doc, {}, undefined, {
    player: (async () => {
      const object = new THREE.Object3D();
      roots.push(object);
      return { object, setPose: () => undefined, idleArms: () => ({ rightArm: {}, leftArm: {} }) };
    }) as never,
  });
  const out: number[] = [];
  for (const t of times) {
    run.instance.update(t);
    await (run.instance as unknown as { pending?(): Promise<void> | null }).pending?.();
    run.instance.update(t);
    const e = roots[0]!.parent!.parent!.matrix.elements;
    out.push((Math.atan2(e[8]!, e[10]!) * 180) / Math.PI);
  }
  return out;
}
const near = (a: number, b: number) => expect(Math.abs(((a - b + 540) % 360) - 180)).toBeLessThan(0.1);

describe('T-ANIM-FACE 移动时转身', () => {
  it('朝着走的方向；还没走时朝第一步，停下时保持，转弯是连续的', () => {
    const doc = make([walker(corner)]);
    const [start, right, held, away, end] = yaws(doc, [0, 0.5, 1.5, 2.5, 3.9]);
    expect(start).toBeCloseTo(90);
    expect(right).toBeCloseTo(90);
    expect(held).toBeCloseTo(90);
    expect(away).toBeCloseTo(180);
    expect(end).toBeCloseTo(180);
    const all = yaws(doc, Array.from({ length: 241 }, (_, i) => i / 60));
    const steps = all.slice(1).map((v, i) => Math.abs(v - all[i]!));
    expect(Math.max(...steps)).toBeLessThan(10);
    // 起止平缓：刚开始转的那几帧比中间慢得多
    expect(steps.find((s) => s > 0.01)!).toBeLessThan(1);
  });

  it('提前转、程度键、旋转 Y 加在上面；绕圈时不会倒着转回去', () => {
    const plain = make([walker(corner)]);
    const early = make([walker(corner, { face: { smooth: 0.35, lead: 0.5 } })]);
    expect(yaws(early, [1.5])[0]).toBeCloseTo(yaws(plain, [2])[0]!, 1);
    expect(yaws(make([walker({ ...corner, facing: 0.5 })]), [0.5])[0]).toBeCloseTo(45);
    // 走两圈，再把程度降到 0：从最近的一边转回正面，不倒着转两圈
    const n = 48;
    const ring = (f: (a: number) => number) => ({ keys: Array.from({ length: n + 1 }, (_, i) => ({ t: (i / n) * 3, v: Math.round(f((i / n) * Math.PI * 4) * 300) })) });
    const round = yaws(make([walker({ x: ring(Math.sin), z: ring(Math.cos), facing: keys([3.2, 1], [3.8, 0]) })]), Array.from({ length: 41 }, (_, i) => 3 + i / 40));
    expect(Math.max(...round.slice(9).map(Math.abs))).toBeLessThanOrEqual(181);
    expect(round.at(-1)).toBeCloseTo(0);
  });

  it('原地晃动和瞬移不转身；正好掉头时一路转过去', () => {
    const doc = make([walker({ x: keys([0, 0], [1, 300], [1.2, 302], [1.4, 299], [1.6, 301]), z: keys([0, 0, 'hold'], [2, 2000]) })]);
    for (const v of yaws(doc, [0.5, 1.3, 1.6, 2.5])) expect(v).toBeCloseTo(90);
    const back = yaws(make([walker({ x: keys([0, 0], [1, 300], [2, 0]) })]), Array.from({ length: 61 }, (_, i) => 0.5 + i / 60));
    expect(Math.abs(back.at(-1)! - back[0]!)).toBeCloseTo(180);
    expect(Math.max(...back.slice(1).map((v, i) => Math.abs(v - back[i]!)))).toBeLessThan(20);
  });

  // 测试用的假 ctx 把缓动都当成匀速，所以这里的键不写缓动
  it('Worker 和编辑器一致，乱序取帧结果相同：关键帧、循环、链接、铺在地上的路径', async () => {
    const path = { points: [{ x: -300, y: 0, out: { x: 100, y: 200 } }, { x: 300, y: 100, in: { x: -100, y: 100 } }], flat: true };
    const times = [0, 0.4, 1.05, 1.5, 2, 2.13, 3.7];
    for (const doc of [
      make([walker(corner)]),
      make([walker({ x: { ...keys([0, 0], [1, 200]), loop: { after: 'accumulate' } }, z: { ...keys([0, 0], [0.5, 100], [1, 0]), loop: { after: 'repeat' } }, rotY: 20 })]),
      make([walker({}, { links: { x: { source: 'n', prop: 'x' }, z: { source: 'n', prop: 'y', factor: -1 } } }), { id: 'n', name: 'N', type: 'null', props: { x: keys([0, 0], [2, 300]), y: keys([1, 0], [3, 400, 'quadOut']) } }]),
      make([walker({ progress: keys([0, 0], [3, 1]) }, { path })]),
    ]) {
      const mine = yaws(doc, times).map((v) => v + (doc.layers[0]!.props.rotY as number | undefined ?? 0));
      (await played(doc, times)).forEach((v, i) => near(v, mine[i]!));
      const mixed = [5, 0, 3, 6, 1, 4, 2];
      (await played(doc, mixed.map((i) => times[i]!))).forEach((v, k) => near(v, mine[mixed[k]!]!));
    }
  });

  it('铺在地上的路径：上下变成前后，选框的位置和父级坐标一致', () => {
    const doc = make([walker({ progress: keys([0, 0], [2, 1]), y: 50 }, { path: { points: [{ x: 0, y: 0 }, { x: 0, y: 400 }], flat: true } })], { camera: { type: 'perspective', fov: 40 } });
    const at = layerPlanes(resolveDoc(doc), 1, ease).planes[0]!;
    expect(at.origin.x).toBeCloseTo(0);
    expect(at.origin.y).toBeCloseTo(50);
    expect(at.origin.z).toBeCloseTo(-200);
    // 正面朝里
    expect(at.back.z).toBeLessThan(0);
    const f = layerFrames(resolveDoc(doc), 1, ease)[0]!;
    const p = f.floor!.project(30, 200);
    const back = f.floor!.local(p.x, p.y)!;
    expect(back.x).toBeCloseTo(30);
    expect(back.y).toBeCloseTo(200);
  });

  it('踩实步伐按转过之后的朝向落脚', () => {
    const doc = make([walker({ z: keys([0, 0], [4, -800]) })]);
    const planted = plantFeet(doc, 'p', {}, ease);
    if ('error' in planted) throw new Error(planted.error);
    // 往里走时左右对调：右脚在画面右边
    expect(limbAt(resolveDoc(doc).layers[0]!, 'rightFoot', 1, ease)[0]).toBeGreaterThan(5);
    expect((planted.doc.layers[0]!.props.rightFootGoalX as { keys: { v: number }[] }).keys[3]!.v).toBeGreaterThan(5);
  });

  it('不写时文档不变，程度只在打开时有意义', () => {
    const doc = make([{ ...walker(corner), face: undefined }]);
    expect(serializeAnimation(doc)).not.toContain('fac');
    expect(yaws(doc, [0.5, 2.5])).toEqual([0, 0]);
  });

  it('脚本移动的角色和打关键帧的一样转身，和取帧顺序无关（T-ANIM-181）', async () => {
    const keyed = make([walker({ x: keys([0, 0, 'linear'], [1, 400]), z: keys([2, 0, 'linear'], [3, -400]) })]);
    const code = "onFrame((t) => { layer('p').set({ x: clamp(t) * 400, z: -clamp(t - 2) * 400 }); });";
    const times = [3.5, 0.5, 2, 1.5, 0.5];
    const want = await played(keyed, times);
    (await played(make([walker({})], { script: { code } }), times)).forEach((a, i) => near(a, want[i]!));
  });
});
