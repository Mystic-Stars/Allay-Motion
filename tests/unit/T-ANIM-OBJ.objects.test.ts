// T-ANIM-OBJ 不是生物的物体（docs/animation-editor.md 12.14）：抛出、乘坐、掉落物和投掷物。
import { describe, expect, it } from 'vitest';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { seatLayer, throwLayer, type Flight } from '../../apps/desktop/src/shared/animation/flight';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, isKeyed, type AnimationDoc, type AnimProp } from '../../apps/desktop/src/shared/animation/schema';
import { layerPlanes } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { runAnimation, THREE } from './helpers/anim-runtime';

const raw = (...layers: object[]) => ({ kind: 'allay-animation', formatVersion: 3, name: 'a', duration: 10, layers });
const doc = (...layers: object[]): AnimationDoc => AnimationDocSchema.parse(raw(...layers));
const L = (id: string, type: string, props: object = {}, more: object = {}) => ({ id, name: id, type, props, ...more });
const arrow = (props: object = {}, more: object = {}) => L('arrow', 'entity', props, { entity: 'minecraft:arrow', size: 100, ...more });
const at = (d: AnimationDoc, id: string, prop: AnimProp, t: number) => propValue(resolveDoc(d).layers.find((l) => l.id === id)!, prop, t, easeEval);
const place = (d: AnimationDoc, id: string, t: number) => {
  const o = layerPlanes(resolveDoc(d), t, easeEval).planes[d.layers.findIndex((l) => l.id === id)]!.origin;
  return [o.x, o.y, o.z];
};
const fly = (d: AnimationDoc, id: string, flight: Flight) => {
  const r = throwLayer(d, id, flight, easeEval);
  if ('error' in r) throw new Error(r.error);
  AnimationDocSchema.parse(r.doc);
  return r;
};
const near = (a: readonly number[], b: readonly number[], by = 0.5) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${a.join()} ≈ ${b.join()}`).toBeLessThan(by));

describe('T-ANIM-OBJ 抛出', () => {
  it('正好是一条抛物线：横着匀速，竖着二次；顶点在途中和不在途中都对', () => {
    for (const [y, height] of [[0, 200], [300, 100], [-500, 60], [900, 100], [100, 0]] as const) {
      const { doc: d } = fly(doc(arrow({ x: -400, y: 50, z: 30 })), 'arrow', { t: 1, duration: 2, height, to: { x: 600, y, z: -170 } });
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        const t = 1 + 2 * u;
        near([at(d, 'arrow', 'x', t), at(d, 'arrow', 'y', t), at(d, 'arrow', 'z', t)], [-400 + 1000 * u, 50 + (y - 50) * u + 4 * height * u * (1 - u), 30 - 200 * u], 1);
      }
      near([at(d, 'arrow', 'y', 0.5), at(d, 'arrow', 'y', 4)], [50, y]);
    }
  });

  it('箭头跟着速度：每一刻的朝向和走的方向差不到 3 度；扎住后抖几下停住', () => {
    const { doc: d } = fly(doc(arrow()), 'arrow', { t: 0, duration: 1.5, height: 300, to: { x: 700, y: 200, z: 500 } });
    for (let t = 0.05; t < 1.45; t += 0.1) {
      const [a, b] = [place(d, 'arrow', t - 0.01), place(d, 'arrow', t + 0.01)];
      const v = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!).normalize();
      const e = new THREE.Euler(at(d, 'arrow', 'rotX', t) * Math.PI / 180, at(d, 'arrow', 'rotY', t) * Math.PI / 180, 0, 'YXZ');
      expect(new THREE.Vector3(0, 0, 1).applyEuler(e).angleTo(v) * 180 / Math.PI, String(t)).toBeLessThan(3);
    }
    const rest = at(d, 'arrow', 'rotX', 3);
    expect(Math.max(...[1.55, 1.6, 1.65, 1.7, 1.75].map((t) => Math.abs(at(d, 'arrow', 'rotX', t) - rest)))).toBeGreaterThan(0.5);
    expect(at(d, 'arrow', 'rotX', 2)).toBeCloseTo(rest, 3);
  });

  it('飞向图层：打中它那一刻所在的地方，两边在不同的组里也对；不写时间按距离算', () => {
    const d = doc(
      L('left', 'group', { x: -300, rotY: 90, scale: 2 }), arrow({ x: 20 }, { parent: 'left' }),
      L('right', 'group', { y: 200, rotZ: 30 }), L('pig', 'entity', { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 4, v: 800 }] } }, { entity: 'minecraft:pig', size: 100, parent: 'right' }),
    );
    const r = fly(d, 'arrow', { t: 1, to: { layer: 'pig' } });
    // 箭停在身体表面里面一点，不整支埋进去；扔出去的物品飞到中心
    const gap = new THREE.Vector3(...place(r.doc, 'arrow', 1 + r.duration)).distanceTo(new THREE.Vector3(...place(d, 'pig', 1 + r.duration)));
    expect(gap).toBeGreaterThan(20);
    expect(gap).toBeLessThan(75);
    const ball = doc(L('ball', 'item', {}, { item: 'minecraft:snowball', mode: 'thrown' }), ...d.layers.slice(2));
    const hit = fly(ball, 'ball', { t: 1, to: { layer: 'pig' } });
    near(place(hit.doc, 'ball', 1 + hit.duration), place(d, 'pig', 1 + hit.duration), 2);
    expect(r.duration).toBeGreaterThan(0.1);
    expect(r.duration).toBeLessThan(1);
  });

  it('接着扔第二次，前一段照旧；说得出为什么不行', () => {
    const once = fly(doc(arrow()), 'arrow', { t: 0, duration: 1, to: { x: 500, y: 0, z: 0 } }).doc;
    const twice = fly(once, 'arrow', { t: 3, duration: 1, to: { x: 0, y: 300, z: 0 } }).doc;
    for (const t of [0.3, 0.9, 2.5]) near([at(twice, 'arrow', 'x', t), at(twice, 'arrow', 'y', t)], [at(once, 'arrow', 'x', t), at(once, 'arrow', 'y', t)]);
    near([at(twice, 'arrow', 'x', 5), at(twice, 'arrow', 'y', 5)], [0, 300]);
    const why = (d: AnimationDoc, f: Partial<Flight>) => { const r = throwLayer(d, 'arrow', { t: 0, to: { x: 9, y: 9, z: 9 }, ...f }, easeEval); return 'error' in r ? r.error : null; };
    expect(why(doc(arrow({}, { locked: true })), {})).toBe('locked');
    expect(why(doc(arrow({}, { parent: 'p', attach: 'rightHand' }), L('p', 'player')), {})).toBe('attached');
    expect(why(doc(arrow()), { to: { layer: 'none' } })).toBe('target');
    expect(why(doc(arrow()), { to: { x: 0, y: 0, z: 0 } })).toBe('here');
    expect(why(doc(arrow()), { t: 9.9, duration: 1 })).toBe('time');
    expect(why(doc(arrow({}, { links: { x: { source: 'p', prop: 'x' } } }), L('p', 'null')), {})).toBe('linked');
  });
});

describe('T-ANIM-OBJ 乘坐', () => {
  const boat = (more: object = {}) => L('boat', 'entity', { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 4, v: 800 }] } }, { entity: 'minecraft:boat', size: 160, ...more });
  const person = (id: string) => L(id, 'player', { x: 999, rotY: 45 }, { size: 160 });

  it('跟着船走，摆成坐姿，髋部在船底上面；两个人一前一后，再多坐不下', () => {
    const first = seatLayer(doc(boat(), person('a'), person('b'), person('c')), 'a', 'boat');
    if ('error' in first) throw new Error(first.error);
    const d = AnimationDocSchema.parse(first.doc);
    near(place(d, 'a', 4), [place(d, 'boat', 4)[0]!, place(d, 'a', 0)[1]!, place(d, 'boat', 4)[2]!]);
    expect([at(d, 'a', 'rightLegX', 0), at(d, 'a', 'leftLegX', 0), at(d, 'a', 'rotY', 0)]).toEqual([-81, -81, 0]);
    expect(d.layers.some((l) => isKeyed(l.props.y))).toBe(false);
    const second = seatLayer(d, 'b', 'boat');
    if ('error' in second) throw new Error(second.error);
    expect(at(second.doc, 'b', 'z', 0)).toBeLessThan(at(second.doc, 'a', 'z', 0) - 80);
    // 原来挂在别人手上的，坐进船里就不再挂着
    const held = seatLayer(doc(boat(), person('b'), { ...person('a'), parent: 'b', attach: 'rightHand' }), 'a', 'boat');
    if ('error' in held) throw new Error(held.error);
    expect(AnimationDocSchema.parse(held.doc).layers.find((l) => l.id === 'a')).toMatchObject({ parent: 'boat' });
    expect(held.doc.layers.find((l) => l.id === 'a')).not.toHaveProperty('attach');
    expect(seatLayer(second.doc, 'c', 'boat')).toEqual({ error: 'full' });
    expect(seatLayer(second.doc, 'boat', 'a')).toEqual({ error: 'layer' });
    expect(seatLayer(doc(boat(), L('pig', 'entity', {}, { entity: 'minecraft:pig' }), person('a')), 'a', 'pig')).toEqual({ error: 'seat' });
  });
});

describe('T-ANIM-OBJ 掉落物和投掷物', () => {
  const item = (more: object = {}) => L('i', 'item', {}, { item: 'minecraft:apple', size: 100, ...more });
  const seen = async (d: AnimationDoc) => {
    const run = await runAnimation(d);
    return (t: number) => {
      run.instance.update(t);
      run.scene.updateMatrixWorld(true);
      const out: number[] = [];
      run.scene.traverse((o) => (o as { isMesh?: boolean }).isMesh && out.push(...o.matrixWorld.elements.map((v) => +v.toFixed(4))));
      return out;
    };
  };

  it('掉落物转、上下浮，乱序取帧一样；多了叠成几份；平常的不动', async () => {
    const one = await seen(doc(item({ mode: 'dropped' })));
    const a = [0, 1, 2].map(one);
    expect([2, 1, 0].map(one).reverse()).toEqual(a);
    expect(a[1]).not.toEqual(a[0]);
    const still = await seen(doc(item()));
    expect(still(1)).toEqual(still(0));
    const count = async (amount: number) => (await seen(doc(item({ mode: 'dropped', amount }))))(0).length / a[0]!.length;
    expect([await count(1), await count(2), await count(17), await count(33), await count(64)]).toEqual([1, 2, 3, 4, 5]);
  });

  it('扔出去的在三维场景里总是正对镜头', async () => {
    const scene = L('s', 'group', {}, { composite: true, scene3d: true, camera: { type: 'perspective', fov: 50, motion: { curve: 'linear', shake: 0, keys: [{ t: 0, x: 400, y: 300, z: 0, yaw: -30, pitch: -20, roll: 0, fov: 50 }, { t: 2, x: -400, y: 100, z: 0, yaw: 30, pitch: -5, roll: 0, fov: 50 }] } } });
    const run = await runAnimation(doc(scene, item({ parent: 's', mode: 'thrown' })));
    for (const t of [0, 1.3, 2]) {
      run.instance.update(t);
      const c = run.compositions[0]!;
      c.scene.updateMatrixWorld(true);
      let mesh: InstanceType<typeof THREE.Object3D> | null = null;
      c.scene.traverse((o) => { if ((o as { isMesh?: boolean }).isMesh) mesh = o; });
      const camera = run.cameras.at(-1)!;
      camera.updateMatrixWorld(true);
      const [q, k] = [new THREE.Quaternion(), new THREE.Quaternion()];
      mesh!.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      k.setFromRotationMatrix(camera.matrixWorld);
      expect(q.angleTo(k), String(t)).toBeLessThan(1e-3);
    }
  });

  it('掉落物、投掷物不能同时碎裂', () => {
    expect(AnimationDocSchema.safeParse(raw(item({ mode: 'dropped', shatter: {} }))).success).toBe(false);
    expect(AnimationDocSchema.safeParse(raw(item({ mode: 'dropped', amount: 65 }))).success).toBe(false);
  });
});
