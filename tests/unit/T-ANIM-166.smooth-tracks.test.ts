// T-ANIM-166 整条轨道自动平滑：经过每个关键帧、速度连续、停留段不动、不冲过头，存的是现有的贝塞尔缓动
import { describe, expect, it } from 'vitest';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { sampleTrack, type ResolvedTrack } from '../../apps/desktop/src/shared/animation/edit';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { smoothTracks, type SmoothEnds } from '../../apps/desktop/src/shared/animation/smooth';

type K = { t: number; v: number | { $param: string }; ease?: unknown };
const make = (keys: K[], fields: object = {}, layer: object = {}, doc: object = {}): AnimationDoc => AnimationDocSchema.parse({
  ...newAnimationDoc('Smooth', 'Test'), duration: 10, layers: [{ id: 'a', name: 'a', type: 'rect', width: 10, height: 10, props: { x: { keys, ...fields } }, ...layer }], ...doc,
});
const pairs = (...v: [number, number][]) => v.map(([t, x]) => ({ t, v: x }));
const smooth = (d: AnimationDoc, ends: SmoothEnds = 'stop', from = 0, to = 99) => smoothTracks(d, (d.layers[0]!.props.x as { keys: K[] }).keys.filter((k) => k.t >= from && k.t <= to).map((k) => ({ layer: 'a', prop: 'x' as const, t: k.t })), ends, easeEval);
const track = (d: AnimationDoc | null) => d!.layers[0]!.props.x as Exclude<ResolvedTrack, number>;
const at = (d: AnimationDoc | null, t: number) => sampleTrack(track(d), 0, t, easeEval);
const E = 1e-3;
const before = (d: AnimationDoc | null, t: number) => (at(d, t) - at(d, t - E)) / E;
const after = (d: AnimationDoc | null, t: number) => (at(d, t + E) - at(d, t)) / E;
/** 每个关键帧两侧速度相同；相对这条轨道的平均速度 */
function continuous(d: AnimationDoc | null, times: number[], scale: number) {
  for (const t of times) expect(Math.abs(before(d, t) - after(d, t)) / scale, `t=${t}`).toBeLessThan(0.02);
}

describe('T-ANIM-166 整条轨道自动平滑', () => {
  it('经过每个关键帧、速度连续，停留段一动不动，没有一处超出两端的值', () => {
    const keys = pairs([0, 0], [1, 100], [1.5, 400], [3, 420], [4, 420], [6, -80], [7, 20]);
    const d = smooth(make(keys));
    expect(track(d).keys.map(({ t, v }) => ({ t, v }))).toEqual(keys);
    for (const k of keys) expect(at(d, k.t)).toBe(k.v);
    // 最快的一段平均每秒 600
    continuous(d, [1, 1.5, 3, 4, 6], 600);
    expect(track(d).keys[3]).not.toHaveProperty('ease');
    for (let t = 3; t <= 4; t += 0.05) expect(at(d, t)).toBe(420);
    for (const [i, k] of keys.slice(0, -1).entries()) {
      const n = keys[i + 1]!;
      let last = k.v;
      for (let u = 0; u <= 1; u += 0.01) {
        const v = at(d, k.t + (n.t - k.t) * u);
        expect(v).toBeGreaterThanOrEqual(Math.min(k.v, n.v));
        expect(v).toBeLessThanOrEqual(Math.max(k.v, n.v));
        // 一段里不回头
        expect((v - last) * Math.sign(n.v - k.v)).toBeGreaterThanOrEqual(-1e-6);
        last = v;
      }
    }
    // 同方向的关键帧处不停下来，折返处和停留段两端停稳
    expect(after(d, 1)).toBeGreaterThan(100);
    for (const t of [3, 4, 6]) expect(Math.abs(after(d, t))).toBeLessThan(1);
    // 只用现有的贝塞尔，读回来一样
    expect(AnimationDocSchema.parse(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it('首尾停稳或保持速度；匀速的整条轨道保持速度时不变', () => {
    const d = make(pairs([0, 0], [1, 100], [2, 300]));
    expect(after(smooth(d), 0)).toBeLessThan(1);
    expect(before(smooth(d), 2)).toBeLessThan(1);
    expect(after(smooth(d, 'keep'), 0)).toBeGreaterThan(30);
    expect(before(smooth(d, 'keep'), 2)).toBeGreaterThan(200);
    continuous(smooth(d, 'keep'), [1], 100);
    expect(smooth(make(pairs([0, 0], [1, 100], [3, 300])), 'keep')).toBeNull();
    expect(track(smooth(make(pairs([0, 0], [1, 100])))).keys[0]!.ease).toEqual([0.3333, 0, 0.6667, 1]);
  });

  it('自己设过缓动的、保持的段不动，相邻的段接上它那一端的速度', () => {
    const keys: K[] = [{ t: 0, v: 0, ease: 'quadIn' }, { t: 1, v: 100 }, { t: 2, v: 250, ease: 'hold' }, { t: 3, v: 0 }, { t: 4, v: 50 }];
    const d = smooth(make(keys));
    expect(track(d).keys.map((k) => k.ease)).toEqual(['quadIn', expect.any(Array), 'hold', expect.any(Array), undefined]);
    continuous(d, [1], 100);
    expect(before(d, 2)).toBeLessThan(1);
    expect(at(d, 2.9)).toBe(250);
    // 只平滑一部分时接上没平滑的匀速段
    const part = smooth(make(pairs([0, 0], [1, 100], [2, 300], [3, 350])), 'stop', 1, 2);
    expect(track(part).keys.map((k) => k.ease !== undefined)).toEqual([false, true, false, false]);
    continuous(part, [1, 2], 100);
  });

  it('首尾接得上的循环在接缝处也连续，一直转的保持匀速，来回的在两端掉头', () => {
    const repeat = smooth(make(pairs([0, 0], [1, 100], [2, 150], [3, 0]), { loop: { after: 'repeat' } }));
    continuous(repeat, [1, 2, 3, 6], 100);
    const walk = smooth(make(pairs([0, 0], [1, 100], [3, 160]), { loop: { after: 'accumulate' } }));
    continuous(walk, [1, 3, 6], 100);
    expect(after(walk, 3)).toBeGreaterThan(20);
    expect(smooth(make(pairs([0, 0], [2, 360]), { loop: { after: 'accumulate' } }))).toBeNull();
    const back = smooth(make(pairs([0, 0], [1, 100], [2, 160]), { loop: { after: 'pingpong' } }), 'keep');
    continuous(back, [1, 2, 4], 100);
  });

  it('再平滑一次不变；挪过关键帧之后重新算；锁定、链接的跳过，绑定参数的按默认值算', () => {
    const d = smooth(make(pairs([0, 0], [1, 100], [2, 300], [3, 320])))!;
    expect(smooth(d)).toBeNull();
    const moved = structuredClone(d);
    (moved.layers[0]!.props.x as { keys: K[] }).keys[2]!.v = 100;
    const again = smooth(moved);
    expect(at(again, 1.5)).toBe(100);
    continuous(again, [1, 2], 100);
    expect(smooth(make(pairs([0, 0], [1, 100]), {}, { locked: true }))).toBeNull();
    const bound = smooth(make([{ t: 0, v: 0 }, { t: 1, v: { $param: 'far' } }, { t: 2, v: 300 }], {}, {}, { params: [{ key: 'far', label: 'Far', type: 'number', default: 100, min: 0, max: 300 }] }));
    const plain = smooth(make(pairs([0, 0], [1, 100], [2, 300])));
    expect(track(bound).keys.map((k) => k.ease)).toEqual(track(plain).keys.map((k) => k.ease));
    expect((bound!.layers[0]!.props.x as { keys: K[] }).keys[1]!.v).toEqual({ $param: 'far' });
  });
});
