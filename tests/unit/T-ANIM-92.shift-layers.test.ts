import { describe, expect, it } from 'vitest';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { AnimationDocSchema, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { shiftLayers, shiftRange, shiftTargets } from '../../apps/desktop/src/shared/animation/shift-layers';

// T-ANIM-92 整条平移图层（shared/animation/shift-layers.ts）
const keys = (...ts: number[]) => ({ keys: ts.map((t, i) => ({ t, v: i })) });
const make = (layers: Record<string, unknown>[], duration = 4): AnimationDoc =>
  AnimationDocSchema.parse({ kind: 'allay-animation', formatVersion: 2, name: 'T', category: 'overlay', duration, layers: layers.map((l) => ({ name: String(l.id), props: {}, ...(l.type === undefined && { type: 'rect', width: 10, height: 10, color: '#ffffff' }), ...l })) });
const opts = { inside: null, duration: 4, frame: 1 / 60, contents: true };
const layer = (d: AnimationDoc | null, id: string) => d!.layers.find((l) => l.id === id)!;
const times = (d: AnimationDoc | null, id: string, prop: 'x' | 'y' = 'x') => {
  const t = layer(d, id).props[prop];
  return t && typeof t === 'object' && 'keys' in t ? t.keys.map((k) => +k.t.toFixed(6)) : [];
};

describe('T-ANIM-92 整条平移图层', () => {
  it('起止时间和每条关键帧轨道移动同样多；原文档不变，结果通过校验', () => {
    const doc = make([{ id: 'a', from: 0.5, to: 2, props: { x: keys(0.5, 1), y: keys(2) } }]);
    const before = JSON.stringify(doc);
    const next = shiftLayers(doc, ['a'], 0.75, opts);
    expect(layer(next, 'a')).toMatchObject({ from: 1.25, to: 2.75 });
    expect([times(next, 'a'), times(next, 'a', 'y')]).toEqual([[1.25, 1.75], [2.75]]);
    expect(JSON.stringify(doc)).toBe(before);
    expect(AnimationDocSchema.safeParse(next).success).toBe(true);
  });

  it('没设起止的图层往右移：从新的起点一直到最后；移回开头和没动过一样', () => {
    const doc = make([{ id: 'a', props: { x: keys(0, 4) } }]);
    const right = shiftLayers(doc, ['a'], 1, opts)!;
    expect(layer(right, 'a')).toMatchObject({ from: 1 });
    expect(layer(right, 'a').to).toBeUndefined();
    // 超过时长的关键帧还在，移回来就看得见
    expect(times(right, 'a')).toEqual([1, 5]);
    expect(shiftLayers(right, ['a'], -1, opts)).toEqual(doc);
  });

  it('越过片头片尾停住：起点和关键帧不早于 0，起点最晚在最后一帧；几层一起动取最紧的', () => {
    const doc = make([{ id: 'a', from: 1, to: 2, props: { x: keys(0.4, 1) } }, { id: 'b', from: 3, to: 4 }]);
    expect(layer(shiftLayers(doc, ['a'], -9, opts), 'a').from).toBeCloseTo(0.6);
    expect(layer(shiftLayers(doc, ['a'], 9, opts), 'a').from).toBeCloseTo(4 - 1 / 60);
    const both = shiftLayers(doc, ['a', 'b'], 9, opts);
    expect(layer(both, 'b').from).toBeCloseTo(4 - 1 / 60);
    expect(layer(both, 'b').from! - layer(both, 'a').from!).toBeCloseTo(2);
    expect(shiftLayers(make([{ id: 'a' }]), ['a'], -1, opts)).toBeNull();
    // 只移出现区间时关键帧不算限制
    expect(shiftRange(doc, ['a'], { ...opts, contents: false }).min).toBeCloseTo(-1);
  });

  it('只移出现区间：关键帧、整组合成的偏移都不动', () => {
    const doc = make([{ id: 'g', type: 'group', composite: true, offset: 0.5, from: 0.5, to: 2, props: { x: keys(0.5) } }]);
    const next = shiftLayers(doc, ['g'], 1, { ...opts, contents: false });
    expect(layer(next, 'g')).toMatchObject({ from: 1.5, to: 3, offset: 0.5 });
    expect(times(next, 'g')).toEqual([0.5]);
  });

  it('普通的组带着里面的一起走；锁定的不动；空对象不带子图层', () => {
    const doc = make([
      { id: 'g', type: 'group' },
      { id: 'in', parent: 'g', props: { x: keys(1) } },
      { id: 'locked', parent: 'g', locked: true, props: { x: keys(1) } },
      { id: 'n', type: 'null' },
      { id: 'child', parent: 'n' },
    ]);
    expect(shiftTargets(doc, ['g']).sort()).toEqual(['g', 'in']);
    expect(shiftTargets(doc, ['n'])).toEqual(['n']);
    const next = shiftLayers(doc, shiftTargets(doc, ['g']), 1, opts);
    expect([times(next, 'in'), times(next, 'locked')]).toEqual([[2], [1]]);
  });

  it('整组合成改偏移：换回存储的时刻后，里面的图层一个字都不变；连里面一起选中也只动一次', () => {
    const doc = make([{ id: 'g', type: 'group', composite: true, offset: 0.5 }, { id: 'in', parent: 'g', from: 0.25, props: { x: keys(0.1, 1) } }]);
    expect(shiftTargets(doc, ['g', 'in'])).toEqual(['g']);
    const outer = toOuterTime(doc);
    const saved = toLocalTime(shiftLayers(outer, ['g'], 1, opts)!, doc);
    expect(layer(saved, 'g')).toMatchObject({ offset: 1.5, from: 1 });
    expect(layer(saved, 'in')).toEqual(layer(doc, 'in'));
    expect(layer(toOuterTime(saved), 'in').from).toBeCloseTo(1.75);
  });

  it('有时间重映射的整组合成：移动重映射的键，不加偏移', () => {
    const doc = make([{ id: 'g', type: 'group', composite: true, remap: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } }]);
    const g = layer(shiftLayers(doc, ['g'], 1, opts), 'g');
    expect(g).toMatchObject({ remap: { keys: [{ t: 1, v: 0 }, { t: 3, v: 1 }] } });
    expect('offset' in g && g.offset).toBeFalsy();
  });

  it('进了整组合成：按组内时刻移动，换回存储后不早于组内的 0', () => {
    const doc = make([{ id: 'g', type: 'group', composite: true, offset: 1 }, { id: 'in', parent: 'g', from: 0.5, props: { x: keys(0.5) } }]);
    const inside = { ...opts, inside: 'g' };
    expect(shiftRange(toOuterTime(doc, 'g'), ['in'], inside).min).toBeCloseTo(-0.5);
    // 在主时间轴上看，它从 1.5 秒开始，最多移到组的起点 1 秒
    const saved = toLocalTime(shiftLayers(toOuterTime(doc), ['in'], -9, opts)!, doc);
    expect(layer(saved, 'in').from ?? 0).toBeCloseTo(0);
    expect(AnimationDocSchema.safeParse(saved).success).toBe(true);
  });
});
