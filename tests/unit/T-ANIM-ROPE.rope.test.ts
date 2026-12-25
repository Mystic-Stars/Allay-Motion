// T-ANIM-ROPE 绳子（docs/animation-editor.md 13.4）：两头接着图层，中间自然下垂，跟着两头摆。
import { describe, expect, it } from 'vitest';
import { removeLayer, duplicateLayers } from '../../apps/desktop/src/shared/animation/layers';
import { AnimationDocSchema, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ropePart } from '../../apps/desktop/src/shared/animation/roles';
import { updateLayer } from '../../apps/desktop/src/renderer/features/animation/commands-edit';
import { runAnimation, THREE } from './helpers/anim-runtime';
import { playerRig } from './helpers/player-rig';

const raw = (...layers: object[]) => ({ kind: 'allay-animation', formatVersion: 3, name: 'a', duration: 10, layers });
const doc = (...layers: object[]): AnimationDoc => AnimationDocSchema.parse(raw(...layers));
const nul = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'null', props, ...more });
const rope = (props: object = {}, more: object = {}) => ({ id: 'r', name: 'r', type: 'fx', kind: 'rope', start: 'a', target: 'b', props, ...more });

/** 每一刻绳子中心线上的点（从起点到终点） */
async function line(d: AnimationDoc, scene = false, player?: () => unknown) {
  const run = await runAnimation(d, {}, undefined, player && { player: (async () => player()) as never });
  return (t: number) => {
    run.instance.update(t);
    const root = scene ? run.compositions[0]!.scene : run.scene;
    root.updateMatrixWorld(true);
    const out: InstanceType<typeof THREE.Vector3>[] = [];
    root.traverse((o) => {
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

  it('场景里碰到结构的地面就贴着走，屋顶不算；两头不动；没碰到、没有结构时一点不变；乱序取帧一样', async () => {
    const at = { parent: 's' };
    const scene = { id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} };
    // 4 × 3 × 2 格，一格 200：地面在 y = -300，x > 0 那半边的屋顶在 -100 到 100
    const land = (more: object = {}) => ({ id: 'land', name: 'land', type: 'structure', structure: 'minecraft:test', size: 200, ...at, props: { y: -500 }, ...more });
    const x = { keys: [{ t: 0, v: -350 }, { t: 1, v: -250 }] };
    const ends = [nul('a', { x, y: -100 }, at), nul('b', { x: 350, y: -150 }, at)];
    const lay = (slack: number, ...more: object[]) => line(doc(scene, ...more, ...ends, rope({ slack }, { size: 200, ...at })), true);
    const [free, laid] = [await lay(0.4), await lay(0.4, land())];
    const thick = (0.06 * 200) / 2;
    expect(Math.min(...free(0).map((p) => p.y))).toBeLessThan(-320);
    const p = laid(0);
    expect(p.filter((q) => Math.abs(q.y - (-300 + thick)) < 0.01).length).toBeGreaterThan(8);
    expect(Math.min(...p.map((q) => q.y))).toBeGreaterThan(-300);
    expect(Math.max(...p.map((q) => q.y))).toBeLessThan(-99);
    near(p[0]!, [-350, -100, 0]);
    near(p.at(-1)!, [350, -150, 0]);
    const plain = (list: { toArray(): number[] }[]) => list.map((q) => q.toArray());
    expect(plain((await lay(0.02, land()))(0))).toEqual(plain((await lay(0.02))(0)));
    expect(plain((await lay(0.4, land({ hidden: true })))(0))).toEqual(plain(free(0)));
    const times = [0.4, 0.9, 1.2];
    const first = times.map((t) => plain(laid(t)));
    expect([...times].reverse().map((t) => plain(laid(t))).reverse()).toEqual(first);
    // 挂在天花板里的吊链照样垂下来，拖到地上为止
    const lamp = (reach: number) => line(doc(scene, land(), nul('a', { x: 200, y: 0 }, at), rope({}, { target: undefined, reach, size: 200, ...at })), true);
    near((await lamp(200))(0).at(-1)!, [200, -200, 0]);
    near((await lamp(900))(0).at(-1)!, [200, -300 + thick, 0]);
  });

  it('两头接在部位上：起点跟着手掌、另一头在脖子上；没写部位或拿不到时在图层原点；乱序取帧一样', async () => {
    const who = (id: string, x: number) => ({ id, name: id, type: 'player', size: 100, action: 'walk', props: { x: { keys: [{ t: 0, v: x }, { t: 2, v: x + 200 }] }, y: 40, rightArmX: -40 } });
    const people = [who('a', -200), who('b', 200)];
    const rigs: ReturnType<typeof playerRig>[] = [];
    const real = () => (rigs.push(playerRig()), rigs.at(-1)!.handle);
    const parts = { startPart: 'rightHand', targetPart: 'neck' };
    const at = await line(doc(...people, rope({}, parts)), false, real);
    const times = [0.3, 1.1, 1.9];
    const seen = times.map((t) => {
      const p = at(t);
      near(p[0]!, rigs[0]!.palm(), 0.1);
      expect(p.at(-1)!.y).toBeGreaterThan(40 + 30);
      expect(p.at(-1)!.x).toBeGreaterThan(200);
      return p.map((q) => q.toArray());
    });
    expect(Math.abs(seen[0]![0]![2]! - seen[1]![0]![2]!)).toBeGreaterThan(1);
    expect([...times].reverse().map((t) => at(t).map((q) => q.toArray())).reverse()).toEqual(seen);
    const plain = (await line(doc(...people, rope()), false, real))(0);
    near(plain[0]!, [-200, 40, 0]);
    near(plain.at(-1)!, [200, 40, 0]);
    const none = (await line(doc(...people, rope({}, parts)), false, () => ({ ...playerRig().handle, anchor: () => null })))(0);
    expect(none.map((q) => q.toArray())).toEqual(plain.map((q) => q.toArray()));
  });

  it('新绳子：玩家接主手，生物接脖子；部位写错写不进去，换了生物、删了图层时跟着清掉', () => {
    const cow = (entity = 'minecraft:cow') => ({ id: 'b', name: 'b', type: 'entity', entity, size: 100, props: {} });
    expect(ropePart({ type: 'player' })).toBe('rightHand');
    expect(ropePart(cow())).toBe('neck');
    expect(ropePart(nul('a', {}))).toBeUndefined();
    const d = doc(nul('a', {}), cow(), rope({}, { targetPart: 'neck' }));
    const ok = (...l: object[]) => AnimationDocSchema.safeParse(raw(...l)).success;
    expect(ok(nul('a', {}), cow(), rope({}, { targetPart: 'wheel' }))).toBe(false);
    expect(ok(nul('a', {}), cow(), rope({}, { startPart: 'rightHand' }))).toBe(false);
    expect('targetPart' in removeLayer(d, 'b')!.layers.find((l) => l.id === 'r')!).toBe(false);
    const boat = updateLayer(d, 'b', { entity: 'minecraft:boat' })!;
    expect(boat.layers.find((l) => l.id === 'r')).not.toHaveProperty('targetPart');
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
