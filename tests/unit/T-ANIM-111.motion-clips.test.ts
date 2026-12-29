// T-ANIM-111：非破坏性片段保留源、改时序、遮罩、跨角色、合成平移和最终取样。
import { describe, expect, it } from 'vitest';
import { motionExtension } from '../../apps/desktop/src/renderer/features/animation/motionDuration';
import { animationTemplateCode, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { propValue, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { bakeMotionClips } from '../../apps/desktop/src/shared/animation/motion-bake';
import { editMotionClip, insertMotionClip, sequenceMotionClips, type InsertMotionOptions, type MotionResult } from '../../apps/desktop/src/shared/animation/motion-clips';
import { motionClipEnd } from '../../apps/desktop/src/shared/animation/motion-math';
import { addOverlay, mergeOverlay } from '../../apps/desktop/src/shared/animation/overlays';
import { BUILTIN_CLIP_IDS, builtinClipsFor, CLIP_GROUPS } from '../../apps/desktop/src/shared/animation/clip-library';
import { mirrorTracks } from '../../apps/desktop/src/shared/animation/clips';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, DOC_PARAM, MAX_KEYS, newAnimationDoc, type AnimationDoc, type AnimProp, type Layer } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

type Player = Extract<Layer, { type: 'player' }>;
const ease: EaseEval = (e) => e === undefined || e === 'hold' ? (x) => x : easingFn(e);
(globalThis as Record<string, unknown>).__motionEase = ease;
const make = (extra: object = {}, others: object[] = []) => AnimationDocSchema.parse({
  ...newAnimationDoc('O', 'B'), duration: 8, layers: [{ id: 'p', name: 'P', type: 'player', action: 'still', props: {}, ...extra }, ...others],
});
const player = (doc: AnimationDoc) => doc.layers[0] as Player;
const good = (r: MotionResult) => {
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};
const add = (doc: AnimationDoc, name: string, opts: Partial<InsertMotionOptions> = {}) => good(insertMotionClip(doc, 'p', name, { at: 1, name, ...opts }, ease));

describe('T-ANIM-111 动作实例', () => {
  it('T-ANIM-111-LEN 按片段实际末端向上取整到输出帧，不能超过 300 秒、解除时长绑定或忽略出点', () => {
    const doc = add(make(), 'wave', { at: 7.5, repeat: 2, speed: 1.5, hold: 0.05, fadeOut: 0.4 });
    const role = player(doc);
    const clip = role.motionClips![0]!;
    const end = motionClipEnd(clip);
    const rounded = Math.ceil(end * 24) / 24;
    expect(motionExtension(doc, role, clip, null, 24)).toEqual({ duration: rounded });
    expect(motionExtension({ ...doc, duration: rounded }, role, clip, null, 24)).toBeNull();
    expect(motionExtension(doc, role, { ...clip, at: 299 }, null, 24)).toEqual({ reason: 'limit' });
    expect(motionExtension(doc, { ...role, to: 7.9 }, clip, null, 24)).toEqual({ reason: 'trimmed' });
    const bound = AnimationDocSchema.parse({ ...doc, duration: { $param: 'length' },
      params: [{ key: 'length', type: 'duration', label: 'Length', min: 1, default: 8, max: 12 }] });
    expect(motionExtension(bound, player(bound), clip, null, 24)).toEqual({ reason: 'bound' });
    expect(bound.duration).toEqual({ $param: 'length' });
    expect(doc.duration).toBe(8);
  });

  it('T-ANIM-111-LEN 主时间轴和组内时钟都识别有偏移的子合成裁切', () => {
    const group = { id: 'g', type: 'group', name: 'G', props: {}, composite: true, offset: 1.5, length: 2 };
    const doc = add(make({ parent: 'g' }, [group]), 'wave', { at: 1, fadeOut: 0 });
    const view = toOuterTime(doc);
    const check = (d: AnimationDoc, inside: string | null) => motionExtension(d, player(d), player(d).motionClips![0]!, inside, 30);
    expect(check(doc, 'g')).toEqual({ reason: 'nested' });
    expect(check(view, null)).toEqual({ reason: 'nested' });
    const long = add(make({ parent: 'g' }, [{ ...group, length: 3 }]), 'wave', { at: 1, fadeOut: 0 });
    expect(check(toOuterTime(long), null)).toBeNull();
  });

  it('四足动物只屏蔽缺少的尾巴，表情仅供玩家使用', () => {
    for (const entity of ['minecraft:wolf', 'minecraft:cow', 'minecraft:cat', 'minecraft:zombie'] as const) {
      const role = { type: 'entity' as const, entity };
      const doc = make(role);
      for (const id of builtinClipsFor(role)) {
        const result = insertMotionClip(doc, 'p', id, { at: 0, name: id }, ease);
        expect('error' in result ? result.error : 'ok', `${entity} · ${id}`).toBe('ok');
      }
      expect(insertMotionClip(doc, 'p', 'wink', { at: 0, name: 'x' }, ease)).toEqual({ error: 'target' });
    }
    expect(mirrorTracks({ scaleY: [{ t: 0, v: 2 }], scaleZ: [{ t: 0, v: 3 }] })).toEqual({ scaleY: [{ t: 0, v: 2 }], scaleZ: [{ t: 0, v: 3 }] });
  });

  it('表情原位镜像与烘焙均保留原皮肤设置，不额外开启自动眨眼', async () => {
    const doc = add(make(), 'wink', { mirror: true });
    expect(player(doc)).not.toHaveProperty('expression');
    const role = resolveDoc(doc).layers[0]!;
    expect(propValue(role, 'lidRight', 1.36, ease)).toBe(0);
    expect(propValue(role, 'lidLeft', 1.36, ease)).toBe(1);
    let face: Record<string, number> = {};
    const run = await runAnimation(doc, {}, undefined, {
      player: (async () => ({ object: new THREE.Object3D(), setPose: (p: { face: Record<string, number> }) => (face = structuredClone(p.face)) })) as never,
    });
    run.instance.update(0);
    await (run.instance as unknown as { pending?(): Promise<void> | null }).pending?.();
    run.instance.update(1.36);
    expect(face).toMatchObject({ lidLeft: 1, lidRight: 0 });
    const after = good(bakeMotionClips(doc, 'p', ease));
    expect(player(after).expression).toEqual({ brows: false });
    expect(player(after).props.lidLeft).toHaveProperty('keys');
    const custom = add(make({ expression: { brows: false, mouth: [2, 6, 4, 1], blink: { every: 4, seed: 2 } } }), 'grin');
    expect(player(good(bakeMotionClips(custom, 'p', ease))).expression).toEqual(player(custom).expression);
  });

  it('不让旧叠加层烘到同一关节的实例下面。先烘焙动作后可正常合并', () => {
    const next = addOverlay(add(make(), 'wave'), 'p', 'wave', { at: 1.5, name: 'B' });
    if ('error' in next) throw new Error(next.error);
    expect(mergeOverlay(next.doc, 'p', 1, ease)).toEqual({ error: 'motion' });
    expect(mergeOverlay(good(bakeMotionClips(next.doc, 'p', ease)), 'p', 1, ease)).toHaveProperty('doc');
  });

  it('新增保留原轨和一轮快照，局部编辑不把其他选项重置，删除后完整还原', () => {
    const before = make({ props: { headX: 24 } });
    const first = add(before, 'talk', { speed: 2, repeat: 100, mode: 'add', mirror: true, weight: 0.3, mask: ['leftArm'], fadeOut: 0 });
    const c = player(first).motionClips![0]!;
    expect(c.tracks.rightArmX!.length).toBeLessThan(20);
    expect(player(first).props).toEqual(player(before).props);
    const second = good(editMotionClip(first, 'p', c.id, { kind: 'edit', patch: { at: 2 } }, ease));
    expect(player(second).motionClips![0]).toEqual({ ...c, at: 2 });
    expect(player(second).motionClips![0]!.weight).toBe(0.3);
    const role = resolveDoc(second).layers[0]!;
    expect(propValue(role, 'headX', 6.4, ease)).toBe(24);
    expect(propValue(role, 'rightArmX', 6.4, ease)).toBe(0);
    expect(propValue(role, 'leftArmX', 6.4, ease)).toBeLessThan(-10);
    const third = good(editMotionClip(second, 'p', c.id, { kind: 'edit', patch: { mirror: false } }, ease));
    expect(player(third).motionClips![0]!.mask).toEqual(['rightArm']);
    expect(good(editMotionClip(second, 'p', c.id, { kind: 'remove' }, ease))).toEqual(before);
  });

  it('改叠放顺序、重排时间、复制到新角色，按新角色的体型和朝向保留行进位移', () => {
    const base = make({}, [{ id: 'q', name: 'Q', type: 'player', size: 100, props: { rotY: 90 } }]);
    const first = add(add(base, 'wave'), 'swing');
    const c = player(first).motionClips![0]!;
    const raised = good(editMotionClip(first, 'p', c.id, { kind: 'raise' }, ease));
    const arm = (doc: AnimationDoc) => propValue(resolveDoc(doc).layers[0]!, 'rightArmZ', 1.35, ease);
    expect(arm(first)).toBeLessThan(0);
    expect(arm(raised)).toBeGreaterThan(100);
    const sequenced = good(sequenceMotionClips(raised, 'p', 2, ease));
    const clips = player(sequenced).motionClips!;
    expect(clips[0]!.at).toBe(2);
    expect(clips[1]!.at).toBeCloseTo(motionClipEnd(clips[0]!) - clips[1]!.fadeIn);
    const walked = add(base, 'walk');
    const copy = good(editMotionClip(walked, 'p', 'act-1', { kind: 'copy', target: 'q', at: 1 }, ease));
    const [a, b] = resolveDoc(copy).layers;
    expect(propValue(a!, 'z', 7, ease)).toBeGreaterThan(300);
    expect(propValue(b!, 'x', 7, ease)).toBeCloseTo(propValue(a!, 'z', 7, ease) / 2);
    expect(propValue(b!, 'z', 7, ease)).toBeCloseTo(0);
    const inPlace = good(editMotionClip(walked, 'p', 'act-1', { kind: 'edit', patch: { inPlace: true } }, ease));
    expect(propValue(resolveDoc(inPlace).layers[0]!, 'z', 7, ease)).toBeCloseTo(0);
  });

  it('合成外层编辑往返不漂移，修改源和删除原片段不影响实例', () => {
    const doc = make({ parent: 'g' }, [{ id: 'g', name: 'G', type: 'group', props: {}, composite: true, offset: 0.6 }]);
    doc.clips = [{ id: 'one', name: 'One', length: 1, tracks: { headX: [{ t: 0, v: 10 }] } }];
    const next = add(doc, 'one');
    delete next.clips;
    doc.clips[0]!.tracks.headX![0]!.v = -90;
    const outer = toOuterTime(next);
    expect(player(outer).motionClips![0]!.at).toBe(1.6);
    expect(propValue(resolveDoc(outer).layers[0]!, 'headX', 2.4, ease)).toBe(10);
    expect(toLocalTime(outer, next)).toEqual(next);
    const baked = good(bakeMotionClips(next, 'p', ease));
    const committed = AnimationDocSchema.parse(toLocalTime(toOuterTime(baked), next));
    expect(player(committed)).not.toHaveProperty('motionClips');
    expect(propValue(resolveDoc(toOuterTime(committed)).layers[0]!, 'headX', 2.4, ease)).toBeCloseTo(10);
  });

  it('烘焙保留外观和停用的片段，超限或链接不截断原轨', () => {
    const base = add(make({ props: { rightArmZ: 17 } }), 'wave');
    const before = add(base, 'swing', { at: 3.5 });
    const off = good(editMotionClip(before, 'p', 'act-2', { kind: 'edit', patch: { off: true } }, ease));
    const after = good(bakeMotionClips(off, 'p', ease));
    expect(player(after).motionClips).toMatchObject([{ id: 'act-2', off: true }]);
    const [a, b] = [off, after].map((d) => resolveDoc(d).layers[0]!);
    for (let t = 0; t < 8; t += 0.017) expect(Math.abs(propValue(b!, 'rightArmZ', t, ease) - propValue(a!, 'rightArmZ', t, ease))).toBeLessThan(0.3);
    const long = add(make(), 'talk', { repeat: 100 });
    expect(bakeMotionClips(long, 'p', ease)).toEqual({ error: 'tooMany' });
    expect(player(long).props).toEqual({});
    const bad = structuredClone(base);
    player(bad).motionClips![0]!.tracks.headX = Array.from({ length: MAX_KEYS + 1 }, (_, i) => ({ t: i / MAX_KEYS, v: 7 }));
    expect(AnimationDocSchema.safeParse(bad).success).toBe(false);
  });

  it.each(BUILTIN_CLIP_IDS)('默认 %s 的整套动作可烘焙，逐帧误差保持在 0.3 以内', (id) => {
    const animal = (CLIP_GROUPS.animal as readonly string[]).includes(id);
    const doc = add(make(animal ? { type: 'entity', entity: 'minecraft:wolf' } : {}), id);
    const result = bakeMotionClips(doc, 'p', ease);
    const baked = good(result);
    const [a, b] = [doc, baked].map((d) => resolveDoc(d).layers[0]!);
    for (const p of Object.keys(player(doc).motionClips![0]!.tracks) as AnimProp[]) {
      let worst = 0;
      for (let i = 0; i <= 8 * 60; i++) worst = Math.max(worst, Math.abs(propValue(a!, p, i / 60, ease) - propValue(b!, p, i / 60, ease)));
      expect(worst, p).toBeLessThan(0.3);
    }
  });

  it('10 倍速仍保留窄于一次采样间隔的动作峰值和保持跳变', () => {
    const result = insertMotionClip(make(), 'p', { length: 0.2, tracks: {
      headX: [{ t: 0, v: 0 }, { t: 0.04, v: 35, ease: 'hold' }, { t: 0.06, v: 0 }],
    } }, { at: 0.25, speed: 10, name: 'snap', fadeIn: 0, fadeOut: 0 }, ease);
    const a = good(result);
    const b = good(bakeMotionClips(a, 'p', ease));
    for (const t of [0.25, 0.252, 0.254, 0.255, 0.256, 0.258]) {
      const value = (d: AnimationDoc) => propValue(resolveDoc(d).layers[0]!, 'headX', t, ease);
      expect(value(b), String(t)).toBeCloseTo(value(a), 1);
    }
  });

  it('编辑器、实时预览模板及转模板乱序取帧一致，时长参数同步拉伸', async () => {
    const orig = add(add(make({ props: { headX: 5 } }), 'talk', { repeat: 11, speed: 8, mirror: true, mode: 'add', weight: 0.7 }), 'swing', { at: 2.2, mask: ['rightArm', 'grip'] });
    const doc = AnimationDocSchema.parse({ ...orig, duration: { $param: 'len' }, params: [{ key: 'len', type: 'duration', label: { 'zh-CN': 'L', en: 'L' }, default: 8, min: 1, max: 30 }] });
    const role = resolveDoc(doc, { len: 16 }).layers[0]!;
    for (const code of [animationTemplateCode(doc), draftTemplateCode()]) {
      type Pose = { parts: Record<string, { x: number; y: number; z: number }>; bends: Record<string, number>; grip: { mainHand: { rotX: number } } };
      let last: Pose | undefined;
      const run = await runAnimation(doc, { len: 16, [DOC_PARAM]: JSON.stringify(doc) }, code.replaceAll('ctx.ease.from(', 'globalThis.__motionEase('), {
        player: (async () => ({ object: new THREE.Object3D(), setPose: (p: Pose) => (last = structuredClone(p)) })) as never,
      });
      run.instance.update(0);
      await (run.instance as unknown as { pending?(): Promise<void> | null }).pending?.();
      for (const t of [9, 0, 2, 4.74, 3.5, 14, 4.86, 5.9, 3.04, 12.9, 8.8]) {
        run.instance.update(t);
        expect(last!.parts.rightArm!.x).toBeCloseTo(propValue(role, 'rightArmX', t, ease), 6);
        expect(last!.parts.head!.x).toBeCloseTo(propValue(role, 'headX', t, ease), 6);
        expect(last!.bends.rightElbow).toBeCloseTo(propValue(role, 'rightElbow', t, ease), 6);
        expect(last!.grip.mainHand.rotX).toBeCloseTo(propValue(role, 'mainHandRotX', t, ease), 6);
      }
    }
  });
});
