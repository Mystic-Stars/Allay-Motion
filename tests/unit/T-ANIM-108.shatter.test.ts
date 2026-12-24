// T-ANIM-108 碎裂：碎块切得对，轨迹只由时间决定，落地停住，校验和时长伸缩
import { describe, expect, it } from 'vitest';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, THREE, type Run } from './helpers/anim-runtime';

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

  it('T-ANIM-153 分轴缩放、挤压拉伸过的，碎开那一刻大小不跳，落地也按拉伸后的大小', async () => {
    const props = { scaleX: 3, stretch: 4 };
    // 宽 400 × 3 ÷ √4 = 600，高 400 × 4 = 1600
    const v = debris(await start([scene, gem({ at: 1, pieces: 4 }, props, { parent: 's' })]), 1)!;
    expect([Math.min(...axis(v, 0)), Math.max(...axis(v, 0))].map(Math.round)).toEqual([-300, 300]);
    expect([Math.min(...axis(v, 1)), Math.max(...axis(v, 1))].map(Math.round)).toEqual([-800, 800]);
    const rest = debris(await start([scene, gem({ at: 1, pieces: 4, ground: -900 }, props, { parent: 's' })]), 5.9)!;
    expect(Math.min(...axis(rest, 1))).toBeGreaterThan(-900.01);
    expect(Math.max(...axis(rest, 1))).toBeLessThan(-880);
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

  it('模型按盒子裂开，保留碎开那一刻的骨骼姿势，之后不受骨骼影响', async () => {
    // 两个盒子：底座 2 × 1 × 1 格，杆 0.25 × 2 × 0.25 格，杆绕底座顶面的骨骼转。底座没有顶面
    const makeModel = () => {
      const bones = { base: new THREE.Group(), stem: new THREE.Group() };
      const add = (bone: InstanceType<typeof THREE.Group>, part: number, size: [number, number, number], y: number, faces: number[]) => {
        const box = new THREE.BoxGeometry(...size).translate(0, y, 0);
        box.setIndex(faces.flatMap((f) => Array.from(box.index!.array).slice(f * 6, f * 6 + 6)));
        box.clearGroups();
        box.userData.part = new Uint32Array(24).fill(part);
        bone.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial()));
      };
      add(bones.base, 0, [2, 1, 1], 0.5, [0, 1, 3, 4, 5]);
      add(bones.stem, 1, [0.25, 2, 0.25], 1, [0, 1, 2, 3, 4, 5]);
      bones.stem.position.y = 1;
      const object = new THREE.Group().add(bones.base, bones.stem);
      return {
        object, bones: ['base', 'stem'], animations: [],
        setPose: (p: { bones?: Record<string, { rotation: number[] }> }) => void (bones.stem.rotation.z = ((p.bones?.stem?.rotation[2] ?? 0) * Math.PI) / 180),
      };
    };
    const layers = (shatter: object) => [
      scene,
      { id: 'cup', name: 'cup', type: 'model', model: 'c'.repeat(64), size: 100, parent: 's', shatter, props: {} },
      { id: 'b', name: 'b', type: 'bone', bone: 'stem', parent: 'cup', props: { rotZ: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 180 }] } } },
    ];
    const open = (shatter: object) => runAnimation(resolveDoc(doc(layers(shatter))) as never, {}, undefined, { model: (async () => makeModel()) as never });
    const all = (run: Run, t: number) => {
      run.instance.update(t);
      const out: number[][] = [];
      run.scene.traverse((o) => {
        const mesh = o as InstanceType<typeof THREE.Mesh>;
        if (mesh.isMesh && mesh.frustumCulled === false && mesh.parent?.visible) out.push(Array.from(mesh.geometry.getAttribute('position').array));
      });
      return out;
    };
    const run = await open({ at: 1, pieces: 6, ground: 0 });
    expect(all(run, 0.9)).toEqual([]);
    // 一秒时杆转了 90°，朝 −x 横着：长 200，粗 25
    const [base, stem] = all(run, 1) as [number[], number[]];
    const span = (v: number[], k: number) => [Math.min(...axis(v, k)), Math.max(...axis(v, k))].map((x) => Math.round(x) + 0);
    expect([span(stem, 0), span(stem, 1), span(stem, 2)]).toEqual([[-200, 0], [88, 113], [-12, 13]]);
    expect([span(base, 0), span(base, 1), span(base, 2)]).toEqual([[-100, 100], [0, 100], [-50, 50]]);
    // 底座缺顶面：最上面一层仍缺着，下面几层补上了
    const tops = new Set<number>();
    for (let i = 0; i < base.length; i += 9) if (Math.abs(base[i + 1]! - base[i + 4]!) < 1e-3 && Math.abs(base[i + 1]! - base[i + 7]!) < 1e-3) tops.add(Math.round(base[i + 1]!));
    expect(tops.has(100)).toBe(false);
    expect(tops.size).toBeGreaterThan(1);
    // 之后骨骼接着转，碎块不受影响；倒着拖一样；停下时都在地面上
    const later = all(run, 1.5);
    expect(all(run, 0.5)).toEqual([]);
    expect(all(run, 1.5)).toEqual(later);
    expect(all(await open({ at: 1, pieces: 6, ground: 0 }), 1.5)).toEqual(later);
    const rest = all(run, 5.9);
    expect(rest).toEqual(all(run, 5.5));
    expect(Math.min(...rest.flatMap((v) => axis(v, 1)))).toBeCloseTo(0, 2);
    // 切得再细，大小也不会超过总数上限；粗切时一个盒子至少一块
    expect(all(await open({ at: 1, pieces: 1 }), 1)).toHaveLength(2);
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
