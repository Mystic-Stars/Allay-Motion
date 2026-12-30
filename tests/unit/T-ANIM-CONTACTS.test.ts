import { describe, expect, it } from 'vitest';
import type { BakedBlock } from '../../packages/assets/src';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { placeClip } from '../../apps/desktop/src/shared/animation/clips';
import { staleContacts } from '../../apps/desktop/src/shared/animation/contact-tracks';
import { sampleTrack, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { footEvents, FootRequestSchema, stepSound, type FootRequest } from '../../apps/desktop/src/shared/animation/foot-events';
import { blockGround, blockGroundKey, groundUnder, groundY, type GroundHit } from '../../apps/desktop/src/shared/animation/ground';
import { carryProp, carryProps } from '../../apps/desktop/src/shared/animation/hand-contact';
import { plantFeet, setLimb, solveFootfalls } from '../../apps/desktop/src/shared/animation/limbs';
import { insertMotionClip } from '../../apps/desktop/src/shared/animation/motion-clips';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, isKeyed, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const line = (a: number, b: number) => ({ keys: [{ t: 0, v: a }, { t: 4, v: b }] });
const actor = { id: 'hero', name: 'A', type: 'player', size: 100, action: 'walk', parent: 's', props: { y: 100, z: line(-185, 185) } };
const slab = { id: 'deck', name: 'B', type: 'block', parent: 's', size: 200, block: 'minecraft:oak_planks', props: { y: -100, z: -100 } };
const scene = (layers: object[] = [actor, slab, { ...slab, id: 'grass', block: 'minecraft:grass_block', props: { y: -100, z: 100 } }], group = {}) =>
  AnimationDocSchema.parse({ ...newAnimationDoc('L', 'B'), duration: 4, layers: [{ id: 's', name: 'S', type: 'group', scene3d: true, composite: true, ...group }, ...layers] });
const named = new Set(['minecraft:block.wood.step', 'minecraft:block.grass.step', 'minecraft:block.stone.step']);
const run = (doc: AnimationDoc, options: Partial<FootRequest> = {}, sounds = named) => footEvents(doc, FootRequestSchema.parse({ layer: 'hero', sounds: true, markers: true, ...options }), ease, groundUnder(resolveDoc(doc), 'hero', ease, new Map()), sounds, (s) => `${s.foot} ${s.block}`);
const ok = (r: { doc: AnimationDoc } | { error: string }) => {
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};

describe('T-ANIM-CONTACTS 地面和脚步', () => {
  it('落脚、标记和脚步声使用同一组时间，前后脚踩到不同材质，重算不叠加', () => {
    const original = scene();
    const doc = ok(run(original, { track: 4, gain: 0.65 }));
    expect(doc.sounds.map((s) => s.at)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(doc.sounds.map((s) => s.at)).toEqual(doc.markers!.map((m) => m.t));
    expect(doc.sounds.map((s) => s.sound)).toEqual([...Array(4).fill('minecraft:block.wood.step'), ...Array(4).fill('minecraft:block.grass.step')]);
    expect(doc.sounds.every((s) => s.track === 4 && s.gain === 0.65)).toBe(true);
    expect(staleContacts(doc, 'hero')).toEqual([]);
    expect(ok(run(doc, { track: 4, gain: 0.65 }))).toEqual(doc);
    expect(original.sounds).toHaveLength(0);
    expect(original.layers[1]).not.toHaveProperty('ik');
    expect(stepSound('test:metal', new Set(['test:block.metal.step']))).toBe('test:block.metal.step');
    expect(stepSound('minecraft:red_wool', new Set(['minecraft:block.wool.step']))).toBe('minecraft:block.wool.step');
  });

  it('独立半砖的模型面按格子中心算高度，隐藏、过了出点、不同场景均不算', () => {
    const half = scene([actor, slab, { ...slab, id: 'hidden', hidden: true }, { ...slab, id: 'gone', to: 0.1 }, { ...slab, id: 'outside', parent: undefined }]);
    const resolved = resolveDoc(half);
    const quad = { dir: 'up', pos: [0, 0.5, 0, 0, 0.5, 1, 1, 0.5, 1, 1, 0.5, 0] };
    const baked = { parts: [{ choices: [{ quads: [quad] }] }] } as unknown as BakedBlock;
    const map = new Map([[blockGroundKey(slab.block), blockGround(slab.block, baked)]]);
    const under = groundUnder(resolved, 'hero', ease, map)!;
    const hits: GroundHit[] = [];
    expect(under([0, 0, -130], 0.5, 101, (h) => hits.push(h))).toBe(-100);
    expect(hits).toMatchObject([{ block: slab.block, layer: 'deck', single: true }]);
    expect(groundY(resolved, 'hero', 0.5, ease, map)).toBeCloseTo(0);
    expect(under([0, 0, 400], 0.5, 101)).toBeNull();
    const deck = scene([actor, { ...slab, props: { y: -50, z: -100 } }]);
    const raised = ok(run(deck));
    const goal = resolveDoc(raised).layers[1]!.props.leftFootGoalY;
    expect(sampleTrack(goal, 0, 0.25, ease)).toBeCloseTo(50);
  });

  it('动作实例按自带步相处理镜像、变速、循环、原地，片段外松开；旧关键帧能识别交替步态', () => {
    const still = scene([{ ...actor, action: 'still', props: { y: 100 } }]);
    const moved = ok(insertMotionClip(still, 'hero', 'walk', { name: 'walk', at: 1, speed: 2, repeat: 3, mirror: true, inPlace: true }, ease));
    const walked = ok(run(moved));
    expect(walked.sounds.map((e) => e.at)).toEqual([1, 1.25, 1.5, 1.75, 2, 2.25]);
    expect(walked.markers![0]!.label).toContain('rightFoot');
    const strength = resolveDoc(walked).layers[1]!.props.rightFootIk;
    expect([0, 1.5, 3].map((t) => sampleTrack(strength, 1, t, ease))).toEqual([0, 1, 0]);
    const limp = ok(insertMotionClip(still, 'hero', 'limp', { name: 'limp', at: 0, speed: 1.25, repeat: 2 }, ease));
    expect(ok(run(limp)).sounds.map((e) => e.at)).toEqual([0, 0.55, 1, 1.55]);
    const old = ok(placeClip(still, 'hero', 'walk', { at: 0, repeat: 4, fadeIn: 0, fadeOut: 0 }, ease));
    const sampled = ok(run(old));
    expect(sampled.sounds.length).toBeGreaterThanOrEqual(6);
    expect(sampled.sounds.length).toBeLessThanOrEqual(8);
    expect(solveFootfalls(still, 'hero', {}, ease)).toEqual({ error: 'gait' });
  });

  it('重算保护改值、手加和删除的键与事件，区间前后仍会显示过期；完全重算能清除旧记录', () => {
    const doc = ok(run(scene()));
    const goal = doc.layers[1]!.props.leftFootGoalZ;
    if (!isKeyed(goal)) throw new Error('missing goal');
    const at = goal.keys.find((k) => k.t === 1)!;
    at.v = -33;
    goal.keys.push({ t: 1.2, v: 3 });
    goal.keys = goal.keys.filter((k) => k.t !== 1.5).sort((a, b) => a.t - b.t);
    doc.sounds[2]!.gain = 0.12;
    doc.markers![3]!.label = 'edited';
    doc.sounds.splice(3, 1);
    doc.layers[1]!.props.z = line(-185, 120);
    expect(staleContacts(doc, 'hero')).toHaveLength(3);
    const part = ok(run(doc, { from: 1, to: 2 }));
    const kept = part.layers[1]!.props.leftFootGoalZ;
    if (!isKeyed(kept)) throw new Error('missing goal');
    expect(kept.keys.find((k) => k.t === 1)?.v).toBe(-33);
    expect(kept.keys.find((k) => k.t === 1.2)?.v).toBe(3);
    expect(kept.keys.find((k) => k.t === 1.5)).toBeUndefined();
    expect(kept.keys.filter((k) => k.t < 1 || k.t > 2)).toEqual(goal.keys.filter((k) => k.t < 1 || k.t > 2));
    expect(part.layers[1]!.props.rightFootIk).toEqual(doc.layers[1]!.props.rightFootIk);
    expect(part.layers[1]!.props.leftFootIk).toEqual(doc.layers[1]!.props.leftFootIk);
    expect(part.sounds.find((s) => s.at === 1)?.gain).toBe(0.12);
    expect(part.sounds.find((s) => s.at === 1.5)).toBeUndefined();
    expect(part.markers!.find((m) => m.t === 1.5)?.label).toBe('edited');
    expect(staleContacts(part, 'hero').map((s) => [s.from, s.to])).toEqual(Array(3).fill([[0, 1], [2, 4]]).flat());
    const full = ok(run(part, { keep: false }));
    expect(staleContacts(full, 'hero')).toEqual([]);
    expect(full.sounds).toHaveLength(8);
    full.layers[2]!.props.y = -60;
    expect(staleContacts(full, 'hero')).toHaveLength(3);
  });

  it('只写声音，不碰 IK 或已有标记，按合成偏移落到主时间轴；无法唯一反查时拒绝', () => {
    const source = scene([actor], { offset: 0.5 });
    const doc = ok(run(source, { feet: false, markers: false }));
    expect(doc.layers[1]).not.toHaveProperty('ik');
    expect(doc.markers).toBeUndefined();
    expect(doc.sounds.map((s) => s.at)).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(run(scene([actor], { remap: line(4, 0) }))).toEqual({ error: 'remap' });
    expect(run(source, {}, new Set())).toEqual({ error: 'missing' });
    source.markers = Array.from({ length: 64 }, (_, i) => ({ id: `m${i}`, t: 0 }));
    expect(run(source)).toEqual({ error: 'markerLimit' });
    expect(source.sounds).toEqual([]);
    expect(plantFeet(scene([{ ...actor, ik: { leftFoot: { target: 'deck' } } }, slab]), 'hero', {}, ease)).toEqual({ error: 'target' });
    expect(plantFeet(scene([{ ...actor, speed: Number.MIN_VALUE }]), 'hero', {}, ease)).toEqual({ error: 'gait' });
    expect(FootRequestSchema.safeParse({ layer: 'hero', track: 17 }).success).toBe(false);
  });

  it('区间短于一步、主动关闭再重建、手调落点和换材质后仍保持正确的目标与音效', () => {
    const short = ok(run(scene(), { from: 0.18, to: 0.35, markers: false, sounds: false }));
    expect(short.layers[1]).toHaveProperty('props.rightFootGoalZ.keys');
    const first = ok(run(scene()));
    const off = ok(setLimb(first, 'hero', 'leftFoot', { on: false }, 0, ease));
    const rebuilt = ok(run(off));
    const corrected = rebuilt.layers[1]!.props.leftFootGoalZ;
    if (!isKeyed(corrected)) throw new Error('missing goal');
    corrected.keys.find((k) => k.t === 1)!.v = 25;
    const updated = ok(run(rebuilt));
    expect(updated.sounds.find((s) => s.at === 1)!.sound).toBe('minecraft:block.grass.step');
    const reset = ok(run(updated, { keep: false }));
    expect(reset.sounds.find((s) => s.at === 1)!.sound).toBe('minecraft:block.wood.step');
  });

  it('按真实结构方块的调色板选音效，斜坡、半砖同样取最上面的有效面', () => {
    const doc = scene([actor, { id: 'bridge', type: 'structure', name: 'T', structure: 'minecraft:bridge', parent: 's', size: 400, props: { y: -200 } }]);
    const quad = { dir: 'up', pos: [0, 0.5, 0, 0, 0.5, 1, 1, 0.5, 1, 1, 0.5, 0] };
    const baked = { parts: [{ choices: [{ quads: [quad] }] }] } as unknown as BakedBlock;
    const bridge = blockGround('minecraft:oak_slab[type=bottom]', baked);
    const ground = groundUnder(resolveDoc(doc), 'hero', ease, new Map([['bridge', bridge]]));
    const result = footEvents(doc, FootRequestSchema.parse({ layer: 'hero', sounds: true, feet: false }), ease, ground, named, () => '');
    expect(ok(result).sounds.map((s) => s.sound)).toEqual(Array(8).fill('minecraft:block.wood.step'));
  });

  it('先上台阶再撤掉、重新抬高地面时，身体 Y 不会叠加旧的自动修正', () => {
    const first = scene();
    first.layers[3]!.props.y = -50;
    const raised = ok(run(first));
    const height = (doc: AnimationDoc) => sampleTrack(resolveDoc(doc).layers[1]!.props.y, 0, 3, ease);
    expect(height(raised)).toBeCloseTo(150);
    raised.layers[3]!.props.y = -100;
    const unchanged = ok(run(raised));
    expect(height(unchanged)).toBeCloseTo(100);
    unchanged.layers[3]!.props.y = -25;
    const high = ok(run(unchanged));
    expect(height(high)).toBeCloseTo(175);
    expect(ok(run(high))).toEqual(high);
  });
});

describe('T-ANIM-CONTACTS 手部接触', () => {
  it('接触前原地，拿起和放下时保持世界位置，放下后不再跟角色走', () => {
    const prop = { id: 'prop', name: 'I', type: 'item', parent: 's', item: 'minecraft:apple', props: { x: 50, y: 60, z: 40 } };
    const source = scene([{ ...actor, props: { x: line(0, 400) } }, prop, { ...prop, id: 'moving', props: { x: line(0, 50) } }]);
    expect(carryProps(source, 'hero').map((l) => l.id)).toEqual(['prop']);
    const socket = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    const opt = { layer: 'hero', prop: 'prop', limb: 'leftHand' as const, from: 1, to: 2, markers: true };
    const names = { held: ' held', released: ' free', grab: 'grab', drop: 'drop' };
    expect(carryProp(source, opt, ease, null, null, names)).toEqual({ error: 'unready' });
    const result = carryProp(source, opt, ease, socket(20), socket(30), names);
    if ('error' in result) throw new Error(result.error);
    const doc = ok(result);
    const layer = (id: string | null) => doc.layers.find((l) => l.id === id);
    expect(layer('prop')).toMatchObject({ parent: 's', to: 1, props: { x: 50 } });
    expect(layer(result.held)).toMatchObject({ parent: 'hero', attach: 'leftHand', from: 1, to: 2, props: { x: -70 } });
    expect(layer(result.released)).toMatchObject({ parent: 's', from: 2, props: { x: 160, y: 60, z: 40 } });
    expect(layer(result.released)).not.toHaveProperty('attach');
    expect(doc.markers!.map((m) => m.t)).toEqual([1, 2]);
    expect(source.layers).toHaveLength(4);
  });
});
