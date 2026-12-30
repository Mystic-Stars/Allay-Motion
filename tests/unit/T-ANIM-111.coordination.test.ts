// T-ANIM-111-PAIR：预览与写入共用的衔接、配对和边界检查，不依赖 GPU。
import { describe, expect, it } from 'vitest';
import {
  activeMotions, applyCoordination, automaticFade, canHandoff, CoordinationCommandSchema, motionPartners, planCoordination,
  type Coordination, type CoordinationContext, type CoordinationPlan,
} from '../../apps/desktop/src/renderer/features/animation/motionCoordinationPlan';
import { insertMotionClip, type InsertMotionOptions, type MotionRole } from '../../apps/desktop/src/shared/animation/motion-clips';
import { motionClipEnd, motionCycleTime } from '../../apps/desktop/src/shared/animation/motion-math';
import { propValue, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, MAX_ANIMATION_MARKERS, MAX_MOTION_CLIPS, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { toOuterTime, toLocalTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { easingFn } from '../../packages/ui/src/editor/easing';

const ease: EaseEval = (e) => !e || e === 'hold' ? (x) => x : easingFn(e);
const context: CoordinationContext = { fps: 24, inside: null, names: { offer: '递出', receive: '接过', marker: '同步点' } };
const actor = (id: string, patch: object = {}) => ({ type: 'player', name: id, id, props: {}, action: 'still', ...patch });
const scene = (left: object = {}, right: object = {}, extra: object[] = [], duration = 8) => AnimationDocSchema.parse({
  ...newAnimationDoc('A', 'B'), duration, layers: [actor('a', left), actor('b', right), ...extra],
});
const role = (doc: AnimationDoc, i = 0) => doc.layers[i] as MotionRole;
const add = (doc: AnimationDoc, layer: string, source: string | number, at: number, patch: Partial<InsertMotionOptions> = {}) => {
  const clip = typeof source === 'string' ? source : { length: 1, tracks: { headX: [{ t: 0, v: source }] } };
  const result = insertMotionClip(doc, layer, clip, { name: String(source), at, ...patch }, ease);
  if ('error' in result) throw new Error(result.error);
  return AnimationDocSchema.parse(result.doc);
};
const hand = { kind: 'handoff', layer: 'a', partner: 'b', at: 1, speed: 1, otherSpeed: 2, mirror: false, otherMirror: false, mark: true } as const;
const join = { kind: 'transition', layer: 'a', first: 'act-1', second: 'act-2', at: 0.2, mark: false } as const;
const align = { kind: 'align', layer: 'a', partner: 'b', first: 'act-1', second: 'act-1', at: 2.5, point: 1.5, otherPoint: 1, mark: false } as const;
function plan(doc: AnimationDoc, request: Coordination, ctx = context): CoordinationPlan {
  const parsed = CoordinationCommandSchema.parse({ request, mix: false });
  const out = planCoordination(doc, parsed.request, ctx, ease);
  if ('error' in out) throw new Error(out.error);
  return out;
}
function apply(doc: AnimationDoc, request: Coordination, options: { mix?: boolean; extendTo?: number } = {}) {
  const out = applyCoordination(doc, { request, mix: false, ...options }, context, ease);
  if ('error' in out) throw new Error(out.error);
  return AnimationDocSchema.parse(out.doc);
}

describe('T-ANIM-111-PAIR 自动衔接', () => {
  it('只调整相邻的两个启用实例，保留源、其他片段和原轨。松开前段之前，后段已完全接手', () => {
    const original = scene({ props: { headX: -90 } });
    const doc = add(add(add(add(original, 'a', 10, 0.2, { fadeOut: 0, hold: 0.25 }), 'a', 'grin', 0.9), 'a', 50, 4), 'a', 'salute', 6);
    role(doc).motionClips![1]!.off = true;
    const before = structuredClone(doc);
    const request = { ...join, second: 'act-3' };
    const preview = plan(doc, request);
    const after = apply(doc, request);
    const [a, b, c, d] = role(after).motionClips!;
    const fade = automaticFade(a!, c!, context.fps);
    expect(fade).toBeCloseTo(4 / 24);
    expect(a!.fadeOut).toBe(fade);
    expect(c!.fadeIn).toBe(fade);
    expect(c!.at).toBeCloseTo(1.45 - fade);
    expect(preview.doc).toEqual(after);
    expect(preview.first.before!.fadeOut).toBe(0);
    expect(preview.second.before!.at).toBe(4);
    expect(a!.tracks).toEqual(role(before).motionClips![0]!.tracks);
    expect(b).toEqual(role(before).motionClips![1]);
    expect(d).toEqual(role(before).motionClips![3]);
    expect(role(after).props).toEqual(role(original).props);
    const seen = resolveDoc(after).layers[0]!;
    expect(propValue(seen, 'headX', c!.at, ease)).toBeCloseTo(10);
    expect(propValue(seen, 'headX', c!.at + fade / 2, ease)).toBeCloseTo(30);
    expect(propValue(seen, 'headX', c!.at + fade, ease)).toBeCloseTo(50);
    expect(doc).toEqual(before);
    expect(activeMotions(role(after))).toHaveLength(3);
  });
  it('位移动作在前段结束后才接步，允许改过渡时长，保留重复和速度', () => {
    const doc = add(add(scene(), 'a', 'walk', 0, { speed: 2, repeat: 3, hold: 0.3 }), 'a', 'sprint', 4, { repeat: 2 });
    const preview = plan(doc, { ...join, fade: 0.1 });
    expect(preview.first.clip).toMatchObject({ at: 0.2, speed: 2, repeat: 3, hold: 0.3, fadeOut: 0.1 });
    expect(preview.second.clip.at).toBeCloseTo(2);
    expect(preview.second.clip.fadeIn).toBe(0.1);
    expect(preview.second.clip.repeat).toBe(2);
    expect(planCoordination(doc, { ...join, fade: 0.9 }, context, ease)).toEqual({ error: 'duration' });
    const reversed = { ...join, first: 'act-2', second: 'act-1' };
    expect(planCoordination(doc, reversed, context, ease)).toEqual({ error: 'disabled' });
  });

  it('同时挪动两段时，前段行进方向不会被后段旧位置的转身污染', () => {
    const step = add(scene(), 'a', 'walk', 4, { repeat: 1 });
    const turn = insertMotionClip(step, 'a', { length: 1, tracks: { rotY: [{ t: 0, v: 90 }] } }, { at: 0, name: 'turn', fadeOut: 0 }, ease);
    if ('error' in turn) throw new Error(turn.error);
    const result = plan(turn.doc, { ...join, at: 1.2 });
    expect(result.first.clip.yaw).toBeCloseTo(0);
    expect(result.second.clip.at).toBeCloseTo(2.2);
    expect(result.first.clip.tracks).toEqual(role(step).motionClips![0]!.tracks);
  });
});

describe('T-ANIM-111-PAIR 双人动作配对', () => {
  it('双方独立变速和镜像，接触时刻相同，旧手持、挂点、原轨和快照不动', () => {
    const doc = scene({ items: { mainHand: 'minecraft:stick' }, props: { x: 125 } }, { props: { x: -125 } }, [
      { id: 'sword', name: '挂件', type: 'item', item: 'minecraft:stick', parent: 'a', attach: 'rightHand', props: {} },
    ]);
    doc.clips = [{ id: 'offer', name: '同名自定义', length: 0.3, tracks: { headY: [{ t: 0, v: 5 }] } }];
    const before = structuredClone(doc);
    const request = { ...hand, mirror: true, speed: 10, otherSpeed: 0.5 };
    const p = plan(doc, request);
    expect(p.contact).toBeCloseTo(2.44);
    for (const c of [p.first, p.second]) expect(motionCycleTime(c.clip, p.contact)).toBeCloseTo(0.72, 6);
    expect(p.first.clip).toMatchObject({ source: 'offer', name: '递出', speed: 10, mirror: true });
    expect(p.second.clip).toMatchObject({ source: 'receive', name: '接过', speed: 0.5 });
    const after = apply(doc, request);
    const sampled = resolveDoc(after);
    expect(propValue(sampled.layers[0]!, 'leftArmX', p.contact, ease)).toBeCloseTo(-84);
    expect(propValue(sampled.layers[1]!, 'leftArmX', p.contact, ease)).toBeCloseTo(-84);
    expect(role(after).items).toEqual(role(before).items);
    expect(role(after).props).toEqual(role(before).props);
    expect(after.layers[2]).toEqual(before.layers[2]);
    expect(after.markers).toMatchObject([{ t: p.contact, label: '同步点' }]);
    expect(doc).toEqual(before);
  });

  it('已有片段按原速偏移跨重复轮对齐，保留强度、遮罩和已有同刻标记', () => {
    const doc = add(add(scene(), 'a', 12, 3, { speed: 2, repeat: 3, mask: ['head'], weight: 0.4 }), 'b', 42, 4, { speed: 0.5 });
    doc.markers = [{ id: 'cue', label: '原标记', t: 2.5 }];
    const request = { ...align, mark: true };
    const p = plan(doc, request);
    expect(p.first.clip).toMatchObject({ at: 1.75, weight: 0.4, mask: ['head'], repeat: 3 });
    expect(p.second.clip.at).toBeCloseTo(0.5);
    expect(p.existingMarker).toBe(true);
    expect(apply(doc, request).markers).toEqual(doc.markers);
    expect(planCoordination(doc, { ...align, at: 1 }, context, ease)).toEqual({ error: 'points' });
    expect(planCoordination(doc, { ...align, point: 4 }, context, ease)).toEqual({ error: 'points' });
  });

  it('同一部位重叠或需延长时分别明确确认，按帧扩展到两侧最长的淡出末端', () => {
    const doc = add(scene({}, {}, [], 2), 'a', 'wave', 0.7);
    const p = plan(doc, hand);
    const end = Math.max(motionClipEnd(p.first.clip), motionClipEnd(p.second.clip));
    expect(p.conflicts).toEqual(['a · wave']);
    expect(p.extendTo).toBe(Math.ceil(end * context.fps) / context.fps);
    expect(applyCoordination(doc, { request: hand, mix: true }, context, ease)).toEqual({ error: 'confirm' });
    expect(applyCoordination(doc, { request: hand, mix: false, extendTo: p.extendTo }, context, ease)).toEqual({ error: 'overlap' });
    const after = apply(doc, hand, { mix: true, extendTo: p.extendTo! });
    expect(after.duration).toBe(p.extendTo);
    expect(role(after).motionClips![0]).toEqual(role(doc).motionClips![0]);
    expect(doc.duration).toBe(2);
    expect(planCoordination(doc, { ...hand, at: 299 }, context, ease)).toEqual({ error: 'limit' });
    const bound = AnimationDocSchema.parse({ ...doc, duration: { $param: 'duration' }, params: [{ key: 'duration', type: 'duration', label: 'D', min: 1, default: 2, max: 9 }] });
    expect(planCoordination(bound, hand, context, ease)).toEqual({ error: 'bound' });
  });

  it('锁定、角色相同、部件不符或容量不足时，第一位角色也不留下半段动作', () => {
    expect(planCoordination(scene({}, { locked: true }), hand, context, ease)).toEqual({ error: 'locked' });
    expect(planCoordination(scene(), { ...hand, partner: 'a' }, context, ease)).toEqual({ error: 'layer' });
    const wolf = scene({}, { type: 'entity', entity: 'minecraft:wolf' });
    expect(canHandoff(role(wolf, 1))).toBe(false);
    expect(planCoordination(wolf, hand, context, ease)).toEqual({ error: 'target' });
    const full = add(scene(), 'b', 30, 0.3);
    const clip = role(full, 1).motionClips![0]!;
    role(full, 1).motionClips = Array.from({ length: MAX_MOTION_CLIPS }, (_, i) => ({ ...clip, id: `c-${i}` }));
    const before = structuredClone(full);
    expect(planCoordination(full, hand, context, ease)).toEqual({ error: 'full' });
    expect(full).toEqual(before);
    const markers = scene();
    markers.markers = Array.from({ length: MAX_ANIMATION_MARKERS }, (_, i) => ({ id: `m-${i}`, t: i / 10 }));
    expect(planCoordination(markers, hand, context, ease)).toEqual({ error: 'marker' });
    expect(planCoordination(scene({ hidden: true }), hand, context, ease)).toEqual({ error: 'invisible' });
    expect(planCoordination(scene({}, { to: 1.75 }), hand, context, ease)).toEqual({ error: 'trimmed' });
    expect(planCoordination(scene({ from: 1.1 }), hand, context, ease)).toEqual({ error: 'trimmed' });
  });

  it('同一子合成按局部时间往返，阻止跨合成绑定、重映射误用和裁切', () => {
    const group = { id: 'g', name: 'G', type: 'group', props: {}, composite: true, offset: 1, length: 4 };
    const mixed = scene({ parent: 'g' }, {}, [group]);
    expect(motionPartners(mixed, role(mixed))).toHaveLength(0);
    expect(planCoordination(mixed, hand, context, ease)).toEqual({ error: 'clock' });
    const doc = scene({ parent: 'g' }, { parent: 'g' }, [group]);
    const outer = toOuterTime(doc);
    const result = plan(outer, { ...hand, at: 2 });
    const local = AnimationDocSchema.parse(toLocalTime(result.doc, doc));
    expect(role(local).motionClips![0]!.at).toBeCloseTo(1);
    expect(planCoordination(outer, { ...hand, at: 4 }, context, ease)).toEqual({ error: 'nested' });
    const locked = scene({ parent: 'g' }, { parent: 'g' }, [{ ...group, locked: true }]);
    expect(planCoordination(toOuterTime(locked), { ...hand, at: 2 }, context, ease)).toEqual({ error: 'locked' });
    const remap = scene({ parent: 'g' }, { parent: 'g' }, [{ ...group, offset: undefined, remap: { keys: [{ t: 0, v: 0 }, { t: 2, v: 4 }] } }]);
    expect(planCoordination(remap, hand, context, ease)).toEqual({ error: 'clock' });
    expect(plan(remap, { ...hand, mark: false }, { ...context, inside: 'g' }).first.clip.at).toBeCloseTo(1);
  });

  it('拒绝非法操作和越界参数', () => {
    for (const request of [{ ...hand, speed: 0 }, { ...hand, otherSpeed: 11 }, { ...align, point: -1 }, { ...align, otherPoint: NaN }, { ...join, fade: 0 }, { ...join, layer: '/x' }, { ...hand, script: 'ignored' }]) {
      expect(CoordinationCommandSchema.safeParse({ request, mix: false }).success).toBe(false);
    }
  });
});
