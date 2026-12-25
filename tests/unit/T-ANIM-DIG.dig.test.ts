// T-ANIM-DIG 挖掘和放置（docs/animation-editor.md 12.13）：碎屑特效、裂纹属性、一键的“挖掉”“放上”。
import { describe, expect, it } from 'vitest';
import { applyBlockMotion } from '../../apps/desktop/src/shared/animation/cells';
import { sampleTrack } from '../../apps/desktop/src/shared/animation/edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, type AnimationDoc, type AnimProp } from '../../apps/desktop/src/shared/animation/schema';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { runAnimation, type THREE } from './helpers/anim-runtime';

const raw = (...layers: object[]) => ({ kind: 'allay-animation', formatVersion: 3, name: 'a', duration: 10, layers });
const doc = (...layers: object[]): AnimationDoc => AnimationDocSchema.parse(raw(...layers));
const block = (patch: object = {}) => ({ id: 'b', name: 'b', type: 'block', block: 'minecraft:oak_log', state: { axis: 'x' }, size: 320, props: {}, ...patch });
const house = { id: 'house', name: 'house', type: 'structure', structure: 'minecraft:test/row', size: 80, props: {} };
// 一列三格：石头、空、木板
const DATA = { size: [1, 3, 1] as [number, number, number], palette: ['minecraft:air', 'minecraft:stone', 'minecraft:oak_planks'], blocks: Uint16Array.from([1, 0, 2]) };
const value = (d: AnimationDoc, id: string, prop: AnimProp, t: number) => sampleTrack(d.layers.find((l) => l.id === id)!.props[prop] as Parameters<typeof sampleTrack>[0], prop === 'opacity' || prop === 'scale' ? 1 : 0, t, easeEval);
const run = (d: AnimationDoc, id: string, motion: 'dig' | 'place', t: number, more: object = {}) => {
  const r = applyBlockMotion(d, id, { motion, t, ...more }, easeEval, DATA, () => 'block', '碎屑');
  if ('error' in r) throw new Error(r.error);
  AnimationDocSchema.parse(r.doc);
  return r;
};

describe('T-ANIM-DIG 挖掉和放上', () => {
  it('方块图层：裂纹匀速加深，碎开时藏起来，多出两层碎屑；数值跟着方块的大小', () => {
    const { doc: d } = run(doc(block()), 'b', 'dig', 2, { duration: 1 });
    expect([0, 2, 2.5, 2.999, 3.1].map((t) => +value(d, 'b', 'crack', t).toFixed(2))).toEqual([0, 0, 0.5, 1, 0]);
    expect([2.9, 3].map((t) => value(d, 'b', 'opacity', t))).toEqual([1, 0]);
    const bits = d.layers.filter((l) => l.type === 'fx');
    expect(bits.map((l) => [l.kind, l.name, l.target, l.block, l.state?.axis, l.from, l.emit ?? 0])).toEqual([['debris', '碎屑', 'b', 'minecraft:oak_log', 'x', 2, 1], ['debris', '碎屑', 'b', 'minecraft:oak_log', 'x', 3, 0]]);
    expect([bits[1]!.size, bits[1]!.rest]).toEqual([40, 160]);
    // 再放上来：是好的，稍微涨过头再稳住
    const back = run(d, 'b', 'place', 5).doc;
    expect([4.9, 5].map((t) => value(back, 'b', 'opacity', t))).toEqual([0, 1]);
    expect(value(back, 'b', 'crack', 5.5)).toBe(0);
    expect(value(back, 'b', 'scale', 5.09)).toBeGreaterThan(1.03);
    expect([4, 6].map((t) => value(back, 'b', 'scale', t))).toEqual([1, 1]);
  });

  it('结构里的一格：碎屑从那一格冒出来，下面空几格就掉几格', () => {
    const r = run(doc(house), 'house', 'dig', 0, { at: [0, 2, 0] });
    expect(r.added).toBe(true);
    const bits = r.doc.layers.filter((l) => l.type === 'fx');
    expect(bits).toHaveLength(2);
    expect(bits[1]!.target).toBe('house');
    expect(bits[1]!.props).toMatchObject({ x: 0, y: 200, z: 0 });
    expect(bits[1]!.rest).toBe(120);
    // 本来的大小不是 1 时，放上来以后还是那个大小
    const big = run(doc(block({ props: { scale: 2 } })), 'b', 'place', 1).doc;
    expect(value(big, 'b', 'scale', 3)).toBe(2);
    expect(applyBlockMotion(doc(block({ links: { crack: { source: 'house', prop: 'x' } } }), house), 'b', { motion: 'dig', t: 0 }, easeEval, null, () => '')).toEqual({ error: 'linked' });
  });

  it('裂纹只有方块和方块格有', () => {
    expect(AnimationDocSchema.safeParse(raw({ id: 'x', name: 'x', type: 'text', text: 'x', props: { crack: 1 } })).success).toBe(false);
    expect(doc(block({ props: { crack: 0.5 } })).layers).toHaveLength(1);
  });
});

describe('T-ANIM-DIG 碎屑', () => {
  const pieces = async (fields: object) => {
    const r = await runAnimation(resolveDoc(doc({ id: 'fx', name: 'fx', type: 'fx', kind: 'debris', block: 'minecraft:dirt', ...fields, props: {} })) as never);
    return {
      textures: r.textures,
      at(t: number) {
        r.instance.update(t);
        const out: { p: number[]; crop: number[] }[] = [];
        r.scene.traverse((o) => {
          const mesh = o as InstanceType<typeof THREE.Mesh>;
          const place = mesh.isMesh ? mesh.geometry.getAttribute('fxPlace') : undefined;
          if (!place || !mesh.parent?.visible) return;
          mesh.onBeforeRender(null as never, null as never, (r.cameras.at(-1) ?? r.defaultCamera) as never, null as never, null as never, null as never);
          const look = mesh.geometry.getAttribute('fxLook')!;
          for (let i = 0; i < (mesh.geometry as InstanceType<typeof THREE.InstancedBufferGeometry>).instanceCount; i++) out.push({ p: Array.from(place.array.slice(i * 4, i * 4 + 4)), crop: Array.from(look.array.slice(i * 4 + 2, i * 4 + 4)) });
        });
        return out;
      },
    };
  };

  it('一下子碎开，取方块自己的粒子贴图，每颗裁不同的一小块；落到地面就停住', async () => {
    const run = await pieces({ count: 40, life: 3, rest: 80 });
    expect(run.textures).toEqual(['minecraft:dirt']);
    const first = run.at(0);
    expect(first).toHaveLength(40);
    expect(Math.max(...first.flatMap(({ p }) => p.slice(0, 3).map(Math.abs)))).toBeLessThanOrEqual(72.001);
    expect(new Set(first.map(({ crop }) => crop.join())).size).toBeGreaterThan(20);
    for (const { crop } of first) for (const v of crop) expect(v * 16 % 1 === 0 && v >= 0 && v <= 0.75).toBe(true);
    const [a, b] = [run.at(1.6), run.at(1.9)];
    expect(a).toHaveLength(40);
    for (const { p } of a) expect(p[1]!).toBeGreaterThan(-80);
    const ys = (list: typeof a) => list.map(({ p }) => +p[0]!.toFixed(3)).sort();
    expect(ys(b)).toEqual(ys(a));
    // 倒着取一样
    expect(run.at(0)).toEqual(first);
  });

  it('不落地时一直往下掉；喷发时间大于 0 时从表面陆续掉', async () => {
    expect(Math.min(...(await pieces({ life: 2, rest: 0 })).at(1.3).map(({ p }) => p[1]!))).toBeLessThan(-400);
    const chips = await pieces({ count: 30, life: 1, emit: 1, speed: 0, gravity: 0, radius: 50 });
    const seen = chips.at(0.9);
    expect(seen.length).toBeGreaterThan(10);
    for (const { p } of seen) expect(Math.max(...p.slice(0, 3).map(Math.abs))).toBeCloseTo(50, 2);
  });
});
