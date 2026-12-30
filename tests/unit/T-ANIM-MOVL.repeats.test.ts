import { describe, expect, it } from 'vitest';
import { BUILTIN_CLIPS } from '../../apps/desktop/src/shared/animation/clip-library';
import { stretchKeys } from '../../apps/desktop/src/shared/animation/clips';
import { addOverlay, mergeOverlay, poseValue } from '../../apps/desktop/src/shared/animation/overlays';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';

const doc = AnimationDocSchema.parse({
  ...newAnimationDoc('O', 'B'),
  duration: 300,
  layers: [{ id: 'p', name: 'P', type: 'player', action: 'still', props: {} }],
});

describe('T-ANIM-MOVL 说话片段重复次数', () => {
  it('旧算法在 10 轮展开为 251 键，第 11 轮变成 276 键', () => {
    const clip = BUILTIN_CLIPS.talk;
    const size = (n: number) => Math.max(...Object.values(clip.tracks).map((keys) => stretchKeys(keys, clip.length, 1, n, false).length));
    expect([size(10), size(11)]).toEqual([251, 276]);
  });
  it.each([10, 11, 100])('说话 × %i 可以保存再打开', (repeat) => {
    const result = addOverlay(doc, 'p', 'talk', { at: 1, name: 'Talk', repeat });
    if ('error' in result) throw new Error(result.error);
    const role = result.doc.layers[0]!;
    if (role.type !== 'player') throw new Error('player');
    const size = Math.max(...Object.values(role.overlays![0]!.tracks).map((keys) => keys.length));
    expect(size).toBe(26);
    const parsed = parseAnimation(serializeAnimation(result.doc));
    if (!parsed.ok) throw new Error(parsed.issues[0]?.message);
    const view = resolveDoc(parsed.doc).layers[0]!;
    if (view.type !== 'player') throw new Error('player');
    expect(view.overlays![0]).toMatchObject({ length: 4, repeat, speed: 1 });
    const early = poseValue(view, 'rightArmX', 1.36, () => (v) => v);
    expect(early).toBeCloseTo(-58);
    expect(poseValue(view, 'rightArmX', 1.36 + Math.min(70, repeat - 1) * 4, () => (v) => v)).toBeCloseTo(early);
  });

  it('不改旧工程已展开的轨道。减速、重复在接缝处取末帧，短动作仍可合并', () => {
    const old = AnimationDocSchema.parse({ ...doc, layers: [{ ...doc.layers[0], overlays: [
      { slot: 1, name: '旧', at: 1, length: 2, mode: 'replace', tracks: { headX: [{ t: 0, v: 0 }, { t: 1, v: 4 }, { t: 2, v: 6 }] } },
    ] }] });
    const legacy = resolveDoc(old).layers[0]!;
    if (legacy.type !== 'player') throw new Error('player');
    const linear = () => (x: number) => x;
    expect(poseValue(legacy, 'headX', 2.5, linear)).toBe(5);
    expect(poseValue(legacy, 'headX', 5, linear)).toBe(6);
    const next = addOverlay(doc, 'p', { length: 1, tracks: { headX: [{ t: 0, v: 0 }, { t: 1, v: 40 }] } }, { name: '新', at: 2, speed: 0.5, repeat: 3, fadeIn: 0, fadeOut: 0 });
    if ('error' in next) throw new Error(next.error);
    const role = resolveDoc(next.doc).layers[0]!;
    if (role.type !== 'player') throw new Error('player');
    for (const t of [4, 6, 8, 11]) expect(poseValue(role, 'headX', t, linear)).toBe(40);
    const baked = mergeOverlay(next.doc, 'p', 1, linear);
    if ('error' in baked) throw new Error(baked.error);
    const after = resolveDoc(baked.doc).layers[0]!;
    if (after.type !== 'player') throw new Error('player');
    for (const t of [2.5, 5, 7.5]) expect(Math.abs(poseValue(role, 'headX', t, linear) - poseValue(after, 'headX', t, linear))).toBeLessThan(0.15);
  });

  it('临近时间上限的淡入不会生成超时刻或重合的键', () => {
    for (const at of [299.99, 300]) {
      const result = addOverlay(doc, 'p', 'talk', { name: '新', at });
      if ('error' in result) throw new Error(result.error);
      expect(AnimationDocSchema.safeParse(result.doc).success).toBe(true);
    }
  });
});
