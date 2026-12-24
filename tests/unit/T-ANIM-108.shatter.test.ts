// T-ANIM-108 碎裂：碎块切得对，轨迹只由时间决定，落地停住，校验和时长伸缩
import { describe, expect, it } from 'vitest';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, type Run, type THREE } from './helpers/anim-runtime';

const raw = (layers: unknown[], extra: object = {}) => ({ ...newAnimationDoc('T'), duration: 6, layers, ...extra });
const doc = (layers: unknown[], extra?: object) => AnimationDocSchema.parse(raw(layers, extra));
/** 替身物品是一张 1 × 1 的方片 */
const gem = (shatter: object | undefined, props: object = {}, extra: object = {}) => ({ id: 'gem', name: 'gem', type: 'item', item: 'minecraft:diamond', size: 400, ...(shatter && { shatter }), props, ...extra });
const scene = { id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} };
const start = (layers: unknown[]) => runAnimation(resolveDoc(doc(layers)) as never);

/** 这一刻碎块的顶点（所在合成里的坐标）；没碎开时是 null */
function debris(run: Run, t: number): number[] | null {
  run.instance.update(t);
  let out: number[] | null = null;
  run.scene.traverse((o) => {
    const mesh = o as InstanceType<typeof THREE.Mesh>;
    if (mesh.isMesh && mesh.frustumCulled === false && mesh.parent?.visible) out = Array.from(mesh.geometry.getAttribute('position').array);
  });
  return out;
}
const axis = (v: number[], k: number) => v.filter((_, i) => i % 3 === k);
/** 原来那件（没切开的）现在画不画 */
function whole(run: Run): boolean {
  let seen = false;
  run.scene.traverseVisible((o) => {
    const mesh = o as InstanceType<typeof THREE.Mesh>;
    if (mesh.isMesh && mesh.frustumCulled) seen = true;
  });
  return seen;
}

describe('T-ANIM-108 碎裂', () => {
  it('碎开以前照原样画；碎开那一刻碎块拼起来正好是原来的样子', async () => {
    const run = await start([gem({ at: 1, pieces: 4 }, { x: 100, y: 50 }, { from: 0.5 })]);
    expect(debris(run, 1.4)).toBeNull();
    expect(whole(run)).toBe(true);
    const at = debris(run, 1.5)!;
    expect(whole(run)).toBe(false);
    expect([Math.min(...axis(at, 0)), Math.max(...axis(at, 0))].map(Math.round)).toEqual([-100, 300]);
    expect([Math.min(...axis(at, 1)), Math.max(...axis(at, 1))].map(Math.round)).toEqual([-150, 250]);
    let area = 0;
    for (let i = 0; i < at.length; i += 9) area += Math.abs((at[i + 3]! - at[i]!) * (at[i + 7]! - at[i + 1]!) - (at[i + 6]! - at[i]!) * (at[i + 4]! - at[i + 1]!)) / 2;
    expect(area).toBeCloseTo(400 * 400, 0);
  });

  it('倒着拖、跳着放、单独一帧和顺着放完全一样；换种子才变；碎开以后不跟着图层动', async () => {
    const layers = [scene, gem({ at: 1, ground: -300 }, { x: { keys: [{ t: 0, v: 0 }, { t: 6, v: 900 }] }, rotZ: 15 }, { parent: 's' })];
    const run = await start(layers);
    const times = [1.1, 1.6, 2.4, 5];
    const forward = times.map((t) => debris(run, t));
    for (const i of [3, 1, 0, 2]) expect(debris(run, times[i]!)).toEqual(forward[i]);
    expect(debris(await start(layers), 2.4)).toEqual(forward[2]);
    expect(debris(await start([scene, gem({ at: 1, ground: -300, seed: 2 }, {}, { parent: 's' })]), 2.4)).not.toEqual(forward[2]);
    // 停稳以后图层还在动，碎块不动
    expect(debris(run, 5.9)).toEqual(debris(run, 5.5));
  });

  it('有地面时都停在地面上，没有地面一直往下掉；重力为 0 时不掉', async () => {
    const at = async (shatter: object, t: number) => debris(await start([scene, gem({ at: 0, ...shatter }, {}, { parent: 's' })]), t)!;
    const rest = await at({ ground: -300, bounce: 0.5 }, 6);
    expect(Math.min(...axis(rest, 1))).toBeGreaterThan(-300.01);
    // 薄片躺平在地上
    expect(Math.max(...axis(rest, 1))).toBeLessThan(-290);
    expect(Math.max(...axis(await at({}, 4), 1))).toBeLessThan(-3000);
    expect(Math.max(...axis(await at({ gravity: 0, ground: -300 }, 1), 1))).toBeGreaterThan(100);
  });

  it('场景外的薄片只在画面里转，立着停', async () => {
    const v = debris(await start([gem({ at: 0, ground: -300 })]), 5)!;
    for (const z of axis(v, 2)) expect(z).toBeCloseTo(0, 6);
    expect(Math.max(...axis(v, 1)) - Math.min(...axis(v, 1))).toBeGreaterThan(90);
  });

  it('到了存在时间就消失', async () => {
    const run = await start([gem({ at: 1, life: 0.5 })]);
    expect(debris(run, 1.4)).not.toBeNull();
    expect(debris(run, 1.5)).toBeNull();
    expect(whole(run)).toBe(false);
  });

  it('不能和复制器、逐字动画一起用；时长伸缩时碎开时刻跟着走', () => {
    const ok = (l: unknown) => AnimationDocSchema.safeParse(raw([l])).success;
    expect(ok(gem({}))).toBe(true);
    expect(ok(gem({}, {}, { repeat: { mode: 'grid', cols: 2, rows: 2 } }))).toBe(false);
    expect(ok({ id: 't', name: 't', type: 'text', text: 'Hi', shatter: {}, chars: {}, props: {} })).toBe(false);
    expect(ok({ id: 'r', name: 'r', type: 'rect', shatter: {}, props: {} })).toBe(false);
    const d = doc([gem({ at: 1 })], { duration: { $param: 'd' }, params: [{ key: 'd', label: 'd', type: 'duration', default: 6, min: 1, max: 20 }] });
    expect(resolveDoc(d, { d: 12 }).layers[0]).toMatchObject({ shatter: { at: 2 } });
  });
});
