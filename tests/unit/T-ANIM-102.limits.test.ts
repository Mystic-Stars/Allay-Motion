// T-ANIM-102 长片的上限：总数放宽，限制放在同一刻；看不见的图层不逐帧计算，画面仍只由时间决定
import { describe, expect, it } from 'vitest';
import { AnimationDocSchema, MAX_LAYERS, MAX_LIVE_COMPOSITIONS, newAnimationDoc, parseAnimation, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { runAnimation, type Run } from './helpers/anim-runtime';

const raw = (layers: unknown[], fields: object = {}) => ({ ...newAnimationDoc('Test'), duration: 300, layers, ...fields });
const doc = (layers: unknown[], fields: object = {}): AnimationDoc => AnimationDocSchema.parse(raw(layers, fields));
const problem = (layers: unknown[]) => AnimationDocSchema.safeParse(raw(layers)).error?.issues[0]?.message ?? null;
const rect = (id: string, fields: object = {}) => ({ id, name: id, type: 'rect', width: 100, height: 50, props: {}, ...fields });
const scene = (id: string, from: number, to: number, fields: object = {}) => ({ id, name: id, type: 'group', composite: true, scene3d: true, props: {}, from, to, ...fields });
const over = new RegExp(`${MAX_LIVE_COMPOSITIONS} full-stage compositions at the same time`);

describe('T-ANIM-102 长片的上限', () => {
  it('27 个首尾相接的三维场景、上千个图层能存能读，超过总数才拒绝', () => {
    const shots = Array.from({ length: 27 }, (_, i) => scene(`s${i}`, i * 11, (i + 1) * 11));
    const fill = Array.from({ length: MAX_LAYERS - shots.length }, (_, i) => rect(`r${i}`, { parent: `s${i % 27}`, props: { x: { keys: Array.from({ length: 8 }, (_, k) => ({ t: k, v: k * 10.5, ease: 'cubicInOut' })) } } }));
    const blocks = fill.map((l) => ({ ...l, type: 'block', block: 'minecraft:stone', width: undefined, height: undefined }));
    const d = doc(JSON.parse(JSON.stringify([...shots, ...blocks])));
    expect(d.layers).toHaveLength(MAX_LAYERS);
    const back = parseAnimation(serializeAnimation(d));
    expect(back.ok && back.doc).toEqual(d);
    expect(AnimationDocSchema.safeParse(raw([...d.layers, rect('extra')])).success).toBe(false);
  });

  it('整幅合成按同一刻算：重叠超过上限才拒绝，隐藏的和错开的不算', () => {
    const n = MAX_LIVE_COMPOSITIONS + 1;
    const same = Array.from({ length: n }, (_, i) => scene(`s${i}`, 1, 5));
    expect(problem(same)).toMatch(over);
    expect(problem(same.slice(1))).toBeNull();
    expect(problem([{ ...same[0]!, hidden: true }, ...same.slice(1)])).toBeNull();
    expect(problem([{ ...same[0]!, from: 5, to: 9 }, ...same.slice(1)])).toBeNull();
    expect(problem([{ ...same[0]!, from: 4.9, to: 9 }, ...same.slice(1)])).toMatch(over);
    // 上层的区间也算：放进晚出现的组里就不重叠了
    expect(problem([{ ...same[0]!, parent: 'late' }, ...same.slice(1), { id: 'late', name: 'late', type: 'group', props: {}, from: 5 }])).toBeNull();
  });

  it('组内时刻、时间重映射、错开的份、共用的遮罩源', () => {
    const eight = Array.from({ length: MAX_LIVE_COMPOSITIONS - 1 }, (_, i) => scene(`s${i}`, 10, 12));
    const comp = (fields: object) => ({ id: 'c', name: 'c', type: 'group', composite: true, props: {}, from: 0, ...fields });
    const inner = { id: 'in', name: 'in', type: 'group', composite: true, props: {}, parent: 'c', from: 0, to: 2 };
    // 组晚 10 秒：组内 0–2 秒就是外面的 10–12 秒，和七个场景加组自己撞在一起
    expect(problem([...eight, comp({ offset: 10 }), inner])).toMatch(over);
    expect(problem([...eight, comp({ offset: 20 }), inner])).toBeNull();
    // 重映射算不准，按一直可见算
    expect(problem([...eight, comp({ remap: { keys: [{ t: 0, v: 0 }, { t: 300, v: 300 }] } }), inner])).toMatch(over);
    // 错开播放的最后一份可能晚很久
    expect(problem([...eight, comp({}), rect('late', { blend: 'overlay', to: 1, repeat: { mode: 'linear', count: 3, stagger: 5 } })])).toMatch(over);
    // 遮罩源跟着用它的图层走：自己没有出入点也只在那时占一份
    expect(problem([...eight, comp({}), rect('src'), rect('use', { matte: { source: 'src', mode: 'alpha' }, from: 20 })])).toBeNull();
    expect(problem([...eight, rect('src', { from: 200 }), rect('use', { matte: { source: 'src', mode: 'alpha' } })])).toMatch(over);
  });
});

describe('T-ANIM-102 看不见的图层不逐帧计算', () => {
  const keys = (...v: [number, number][]) => ({ keys: v.map(([t, x]) => ({ t, v: x })) });
  const layers = [
    { id: 'anchor', name: 'anchor', type: 'null', props: { x: keys([0, 0], [10, 1000]) }, to: 1 },
    { id: 'aim', name: 'aim', type: 'null', parent: 'anchor', props: { y: keys([0, 0], [10, 300]) }, hidden: true },
    rect('early', { to: 3, props: { x: keys([0, 0], [9, 900]), rotZ: 20 } }),
    rect('copies', { from: 2, to: 4, props: { x: keys([0, 0], [9, 90]) }, repeat: { mode: 'linear', count: 4, spacing: { x: 50, y: 0 }, stagger: 1 } }),
    { id: 'group', name: 'group', type: 'group', composite: true, offset: 4, from: 4, to: 8, props: { scale: keys([0, 1], [9, 2]) } },
    rect('inside', { parent: 'group', from: 1, to: 3, props: { y: keys([0, 0], [5, 50]) } }),
    rect('blended', { blend: 'overlay', from: 5, to: 6 }),
    scene('world', 3, 7, { look: { fog: { near: 100, far: 2000 }, focus: { target: 'aim' } }, props: { fog: keys([0, 0], [10, 1]) } }),
    { id: 'stone', name: 'stone', type: 'block', block: 'minecraft:stone', parent: 'world', props: { rotY: keys([0, 0], [10, 90]) } },
    { id: 'sun', name: 'sun', type: 'light', kind: 'point', parent: 'world', from: 4, to: 6, props: { x: keys([0, 0], [10, 100]) } },
  ];
  const d = doc(layers, { duration: 12, camera: { type: 'perspective', fov: 50, motion: { target: 'aim', keys: [{ t: 0, x: 0, y: 0, z: 1000, fov: 50 }, { t: 12, x: 500, y: 0, z: 800, fov: 60 }] } } });
  const world = 2;
  /** 这一刻画出来的东西 */
  const picture = (run: Run) => ({
    camera: run.cameras.map((c) => [...c.position.toArray(), ...c.quaternion.toArray()]),
    drawn: run.drawn.map((x) => (x.visible() ? { what: x.what, m: x.matrix().toArray(), o: x.opacity() } : null)),
    surfaces: run.scene.children.map((o) => o.visible),
    scene: run.scene.children.some((o) => o.visible && o.children.includes(run.compositions[world]!.scene)) ? { light: run.compositions[world]!.lighting, look: run.compositions[world]!.look } : null,
  });

  it('来回跳着放，和每一刻新建一份画的完全一样', async () => {
    const run = await runAnimation(resolveDoc(d) as unknown as AnimationDoc);
    let scenes = 0;
    for (const t of [0, 0.5, 3.5, 11, 5.5, 2.9, 9, 6.5, 4, 4.999, 7, 5, 1, 8, 3, 0]) {
      run.instance.update(t);
      const fresh = await runAnimation(resolveDoc(d) as unknown as AnimationDoc);
      fresh.instance.update(t);
      expect(picture(run), `t = ${t}`).toEqual(picture(fresh));
      if (picture(run).scene) scenes++;
    }
    expect(scenes).toBeGreaterThan(3);
  });

  it('出入点之外的场景不再更新，混合层什么都不画时不占合成', async () => {
    const run = await runAnimation(resolveDoc(d) as unknown as AnimationDoc);
    run.instance.update(6);
    const kept = run.compositions[world]!.look;
    for (const t of [8, 9, 10]) run.instance.update(t);
    expect(run.compositions[world]!.look).toBe(kept);
    const overlay = run.scene.children.find((o) => o.userData.blend === 'overlay')!;
    expect(overlay.visible).toBe(false);
    run.instance.update(5.5);
    expect(overlay.visible).toBe(true);
    expect(run.compositions[world]!.look).not.toBe(kept);
  });
});
