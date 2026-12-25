// T-ANIM-ROPE 绳子（docs/animation-editor.md 13.4）：两头接着图层，中间自然下垂，跟着两头摆。
import { describe, expect, it } from 'vitest';
import { removeLayer, duplicateLayers } from '../../apps/desktop/src/shared/animation/layers';
import { AnimationDocSchema, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, THREE } from './helpers/anim-runtime';

const raw = (...layers: object[]) => ({ kind: 'allay-animation', formatVersion: 3, name: 'a', duration: 10, layers });
const doc = (...layers: object[]): AnimationDoc => AnimationDocSchema.parse(raw(...layers));
const nul = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'null', props, ...more });
const rope = (props: object = {}, more: object = {}) => ({ id: 'r', name: 'r', type: 'fx', kind: 'rope', start: 'a', target: 'b', props, ...more });

/** 每一刻绳子中心线上的点（从起点到终点） */
async function line(d: AnimationDoc) {
  const run = await runAnimation(d);
  return (t: number) => {
    run.instance.update(t);
    run.scene.updateMatrixWorld(true);
    const out: InstanceType<typeof THREE.Vector3>[] = [];
    run.scene.traverse((o) => {
      const g = (o as { geometry?: { attributes: Record<string, { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }> } }).geometry;
      if (!g?.attributes.fxColor || !g.attributes.uv) return;
      const at = g.attributes.position!;
      const mid = (i: number) => new THREE.Vector3((at.getX(i) + at.getX(i + 1)) / 2, (at.getY(i) + at.getY(i + 1)) / 2, (at.getZ(i) + at.getZ(i + 1)) / 2).applyMatrix4(o.matrixWorld);
      for (let i = 0; i < at.count; i += 8) out.push(mid(i));
      out.push(mid(at.count - 6));
    });
    return out;
  };
}
const len = (p: { distanceTo(o: never): number }[]) => p.slice(1).reduce((n, q, i) => n + q.distanceTo(p[i] as never), 0);
const near = (a: { toArray(): number[] }, b: readonly number[], by = 0.6) => a.toArray().forEach((v, i) => expect(Math.abs(v - b[i]!), `${a.toArray().join()} ≈ ${b.join()}`).toBeLessThan(by));

describe('T-ANIM-ROPE 绳子', () => {
  it('两头正好在图层上，长度是直线的 1 + slack 倍，每段一样长；0 是直线；陡的、正上正下的也对', async () => {
    for (const [a, b] of [[[-300, 100, 0], [300, 100, 0]], [[-300, 300, 50], [200, -200, -150]], [[0, 300, 0], [0, -100, 0]], [[5, 0, 0], [5.5, -400, 0]]] as const)
      for (const slack of [0, 0.02, 0.1, 0.6, 3]) {
        const p = (await line(doc(nul('a', { x: a[0], y: a[1], z: a[2] }), nul('b', { x: b[0], y: b[1], z: b[2] }), rope({ slack }))))(0);
        const straight = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        near(p[0]!, a);
        near(p.at(-1)!, b);
        expect(len(p as never) / straight, `${a.join()} ${slack}`).toBeGreaterThan(slack === 0.02 ? 0.9999 : (1 + slack) * 0.985);
        expect(len(p as never) / straight).toBeLessThan((1 + slack) * 1.001);
        if (slack === 0) for (const q of p) expect(new THREE.Line3(p[0], p.at(-1)).closestPointToPoint(q, true, new THREE.Vector3()).distanceTo(q)).toBeLessThan(0.1);
        else expect(Math.min(...p.map((q) => q.y))).toBeLessThan(Math.min(a[1], b[1]) + (slack < 0.1 ? 1 : straight * slack));
      }
  });

  it('两头平着时左右对称，中间最低', async () => {
    const p = (await line(doc(nul('a', { x: -300 }), nul('b', { x: 300 }), rope({ slack: 0.2 }))))(0);
    p.forEach((q, i) => near(q, [-p.at(-1 - i)!.x, p.at(-1 - i)!.y, 0]));
    expect(p.reduce((n, q) => (q.y < n.y ? q : n)).x).toBeCloseTo(0, 0);
  });

  it('跟着两头走：猛地停下后荡过头再停住；不动时不晃；乱序取帧一样', async () => {
    const x = (base: number) => ({ keys: [{ t: 0, v: base, ease: 'linear' }, { t: 1, v: base, ease: 'linear' }, { t: 1.6, v: base + 500 }] });
    const at = await line(doc(nul('a', { x: x(-200) }), nul('b', { x: x(200) }), rope({ slack: 0.3 })));
    const belly = (t: number) => { const p = at(t); return p[24]!.x - (p[0]!.x + p.at(-1)!.x) / 2; };
    expect(Math.abs(belly(0.9))).toBeLessThan(0.5);
    expect(belly(1.4)).toBeLessThan(-20);
    expect(Math.max(...Array.from({ length: 30 }, (_, i) => belly(1.7 + i / 20)))).toBeGreaterThan(10);
    expect(Math.abs(belly(9))).toBeLessThan(0.5);
    const times = [0.5, 1.3, 1.7, 3];
    const first = times.map((t) => at(t).map((p) => p.toArray()));
    expect([...times].reverse().map((t) => at(t).map((p) => p.toArray())).reverse()).toEqual(first);
    for (const t of times) near(at(t)[0]!, [-200 + (t <= 1 ? 0 : t >= 1.6 ? 500 : (t - 1) / 0.6 * 500), 0, 0]);
  });

  it('起点可以不写（从图层自己的位置开始），写了就是相对它的偏移；没有另一头时垂下来；draw 放出来多少', async () => {
    const [a, b] = [nul('a', { x: -100, y: 50 }), nul('b', { x: 200 })];
    near((await line(doc(a, b, rope({ x: 10, y: 20 }))))(0)[0]!, [-90, 70, 0]);
    near((await line(doc(a, b, rope({ x: 10, y: 20 }, { start: undefined }))))(0)[0]!, [10, 20, 0]);
    near((await line(doc(a, rope({}, { target: undefined, reach: 240 }))))(0).at(-1)!, [-100, -190, 0]);
    const half = (await line(doc(a, b, rope({ draw: 0.5, slack: 0 }))))(0);
    near(half.at(-1)!, [50, 25, 0]);
  });

  it('接着的图层被删掉就松开，一起复制时接到副本上；用错地方写不进去', () => {
    const d = doc(nul('a', {}), nul('b', {}), rope());
    const left = removeLayer(d, 'a')!.layers.find((l) => l.id === 'r')!;
    expect('start' in left).toBe(false);
    expect(left).toMatchObject({ target: 'b' });
    const copy = duplicateLayers(d, ['a', 'b', 'r'], '副本')!;
    const twin = copy.doc.layers.filter((l) => l.type === 'fx').at(-1)!;
    expect(twin).not.toMatchObject({ start: 'a' });
    const ok = (...l: object[]) => AnimationDocSchema.safeParse(raw(...l)).success;
    expect(ok(nul('a', {}), rope({}, { target: 'gone' }))).toBe(false);
    expect(ok(nul('a', { slack: 1 }))).toBe(false);
    expect(ok(nul('a', {}), { id: 's', name: 's', type: 'fx', kind: 'smoke', start: 'a', props: {} })).toBe(false);
  });
});
