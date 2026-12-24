// T-ANIM-110：关键帧在首尾键之外循环——折回的规则、编辑之后循环还在、时间轴上的菱形、外部客户端的 setLoop。
// Worker 里的求值与这里一致，在 T-ANIM-1.animation-doc.test.ts 里核对。
import { describe, expect, it } from 'vitest';
import { closeLoop, deleteKeys, loopKeyTimes, moveKey, pasteKeys, removeKey, sampleTrack, setKeyEase, setTrackLoop, setValueAt, shiftKeys, toggleKeyAt, type EaseEval, type ResolvedTrack } from '../../apps/desktop/src/shared/animation/edit';
import { AnimationDocSchema, newAnimationDoc, TrackSchema, type LoopMode, type Track } from '../../apps/desktop/src/shared/animation/schema';

const linear: EaseEval = () => (x) => x;
const track = (loop?: { before?: LoopMode; after?: LoopMode }) => ({ keys: [{ t: 1, v: 0 }, { t: 1.5, v: 8 }, { t: 2, v: 10 }], ...(loop && { loop }) });
const at = (tr: ResolvedTrack, ...times: number[]) => times.map((t) => Math.round(sampleTrack(tr, 0, t, linear) * 1e6) / 1e6);

describe('T-ANIM-110 关键帧循环', () => {
  it('重复：每轮从头走，接缝取末键的值；没写的一侧保持端值', () => {
    const tr = track({ after: 'repeat' });
    expect(at(tr, 0, 1, 1.5, 2)).toEqual([0, 0, 8, 10]);
    expect(at(tr, 2.25, 2.5, 3, 3.5, 4)).toEqual([4, 8, 10, 8, 10]);
    expect(at(track({ before: 'repeat' }), 0, 0.25, 0.5, 9)).toEqual([0, 4, 8, 10]);
  });

  it('来回：单数轮倒着走，接缝处连续', () => {
    const tr = track({ before: 'pingpong', after: 'pingpong' });
    expect(at(tr, 2, 2.5, 3, 3.5, 4)).toEqual([10, 8, 0, 8, 10]);
    expect(at(tr, 0, 0.5)).toEqual([10, 8]);
  });

  it('累加：每轮接着上一轮的终点，往前也一样', () => {
    const tr = track({ before: 'accumulate', after: 'accumulate' });
    expect(at(tr, 2, 2.5, 3, 3.5, 11)).toEqual([10, 18, 20, 28, 100]);
    expect(at(tr, 0, 0.5)).toEqual([-10, -2]);
  });

  it('关键帧的时刻只有四位小数：整帧落在接缝上时不会提前跳到下一轮', () => {
    // 末键在第 10 帧（30 fps）：存成 0.3333，比 10/30 早一点
    const tr: ResolvedTrack = { keys: [{ t: 0, v: 0 }, { t: 0.3333, v: 10 }], loop: { after: 'repeat' } };
    expect(sampleTrack(tr, 0, 10 / 30, linear)).toBeCloseTo(10, 1);
    expect(sampleTrack(tr, 0, 20 / 30, linear)).toBeCloseTo(10, 1);
    expect(sampleTrack(tr, 0, 11 / 30, linear)).toBeCloseTo(1, 1);
  });

  it('只有一个键时是常量', () => {
    expect(at({ keys: [{ t: 1, v: 3 }], loop: { after: 'accumulate' } }, 0, 1, 9)).toEqual([3, 3, 3]);
  });

  it('格式：两侧至少写一侧，不认识的方式拒绝；没有 loop 的旧轨道照旧', () => {
    expect(TrackSchema.safeParse(track({ after: 'repeat' })).success).toBe(true);
    expect(TrackSchema.safeParse(track()).success).toBe(true);
    expect(TrackSchema.safeParse({ ...track(), loop: {} }).success).toBe(false);
    expect(TrackSchema.safeParse({ ...track(), loop: { after: 'bounce' } }).success).toBe(false);
  });

  it('设循环：没给的一侧不动，null 去掉，两侧都没有时去掉整个字段；常量不能循环', () => {
    const both = setTrackLoop(track({ before: 'repeat' }), { after: 'pingpong' });
    expect(both).toEqual(track({ before: 'repeat', after: 'pingpong' }));
    expect(setTrackLoop(both!, { before: null, after: null })).toEqual(track());
    expect(setTrackLoop(5, { after: 'repeat' })).toBeNull();
  });

  it('改关键帧之后循环还在', () => {
    const tr: Track = track({ after: 'accumulate' });
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('L', 'B'), duration: 4, layers: [{ id: 'a', name: 'A', type: 'block', block: 'minecraft:stone', props: { x: tr } }] });
    const ref = { layer: 'a', prop: 'x', t: 2 } as const;
    const x = (d: typeof doc | undefined) => d?.layers[0]!.props.x;
    const results = [
      setValueAt(tr, 1.5, 3), setValueAt(tr, 3, 3), toggleKeyAt(tr, 1.2, 1), toggleKeyAt(tr, 1.5, 1), moveKey(tr, 2, 2.4, 4), setKeyEase(tr, 0, 'quadIn'), removeKey(tr, 1), closeLoop(tr, 4),
      x(shiftKeys(doc, [ref], 0.5, 4)?.doc), x(deleteKeys(doc, [ref])),
      x(pasteKeys(doc, { kind: 'allay-keys', version: 1, keys: [{ layer: 'a', prop: 'x', dt: 0, v: 1 }] }, 3, 4).doc),
    ];
    for (const r of results) expect(r).toMatchObject({ loop: { after: 'accumulate' } });
  });

  it('时间轴上循环出来的菱形：落在范围里、不重画原来那一轮，太密时不画', () => {
    expect(loopKeyTimes(track({ after: 'repeat' }), 0, 4, 100)).toEqual([2.5, 3, 3.5, 4]);
    expect(loopKeyTimes(track({ before: 'repeat' }), 0, 4, 100)).toEqual([0, 0.5]);
    const uneven = { keys: [{ t: 0, v: 0 }, { t: 0.2, v: 1 }, { t: 1, v: 0 }], loop: { after: 'pingpong' } } as const;
    expect(loopKeyTimes(uneven, 0, 3, 100)).toEqual([1.8, 2, 2.2, 3]);
    // 滚动到后面时从看得见的那一轮算起
    expect(loopKeyTimes(track({ after: 'repeat' }), 100, 101, 100)).toEqual([100, 100.5, 101]);
    expect(loopKeyTimes({ keys: [{ t: 0, v: 0 }, { t: 0.01, v: 1 }], loop: { after: 'repeat' } }, 0, 300, 100)).toBeNull();
    expect(loopKeyTimes(track(), 0, 4, 100)).toEqual([]);
  });
});
