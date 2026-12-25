// T-ANIM-MOVL：动作叠加层——走路时上半身挥手，腿照走；强度能打关键帧；关掉就和没有一样；合并进关键帧画面不变。
import { describe, expect, it } from 'vitest';
import { placeClip } from '../../apps/desktop/src/shared/animation/clips';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { addOverlay, gaitShare, mergeOverlay, playerGait, poseValue, removeOverlay, setOverlay, type OverlayOptions } from '../../apps/desktop/src/shared/animation/overlays';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { BENDS, ROTATIONS } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc, type Layer } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { runAnimation, THREE } from './helpers/anim-runtime';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
// 假的 ctx 没有真的缓动：换成界面用的那份
(globalThis as Record<string, unknown>).__overlayEase = ease;
type Player = Extract<Layer, { type: 'player' }>;
const make = (fields: object = {}, more: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('O', 'B'), duration: 6, layers: [{ id: 'p', name: 'P', type: 'player', action: 'still', props: {}, ...fields }], ...more });
const role = (doc: AnimationDoc) => doc.layers[0] as Player;
const good = (r: ReturnType<typeof addOverlay>) => {
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};
const over = (doc: AnimationDoc, clip: string, o: Partial<OverlayOptions> = {}) => good(addOverlay(doc, 'p', clip, { at: 1, name: 'x', ...o }));
const walking = () => {
  const r = placeClip(make(), 'p', 'walk', { at: 0, repeat: 6, fadeIn: 0, fadeOut: 0 }, ease);
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};

/** 真正的运行时交给角色模型的姿势 */
async function poses(doc: AnimationDoc, params: Record<string, unknown> = {}): Promise<(t: number) => Record<string, number>> {
  type Pose = { parts: Record<string, { x: number; y: number; z: number }>; bends?: Record<string, number> };
  let last: Pose = { parts: {} };
  const run = await runAnimation(doc, params, animationTemplateCode(doc).replaceAll('ctx.ease.from(', 'globalThis.__overlayEase('), { player: (async () => ({ object: new THREE.Object3D(), setPose: (p: Pose) => (last = structuredClone(p)), idleArms: () => ({ rightArm: {}, leftArm: {} }) })) as never });
  run.instance.update(0);
  await (run.instance as unknown as { pending?(): Promise<void> | null }).pending?.();
  return (t) => {
    run.instance.update(t);
    return { ...Object.fromEntries(Object.entries(last.parts).flatMap(([p, r]) => (['x', 'y', 'z'] as const).map((a) => [`${p}${a.toUpperCase()}`, r[a]]))), ...last.bends };
  };
}
const TIMES = [2.4, 0, 1.05, 5.9, 1.5, 3.3, 0.97, 1.13, 2.9, 4.1, 1.7];
const worst = (a: Record<string, number>, b: Record<string, number>) => Math.max(...[...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0))));

describe('T-ANIM-MOVL 叠加', () => {
  it('走路时挥手：缺省只叠上半身，腿和没叠时一样；原来的关键帧一个不动', async () => {
    const doc = walking();
    const next = over(doc, 'wave');
    const { overlay1, ...rest } = role(next).props;
    expect(rest).toEqual(role(doc).props);
    expect(overlay1).toMatchObject({ keys: [{ t: 1, v: 0 }, { v: 1 }, { v: 1 }, { v: 0 }] });
    const [a, b] = [await poses(doc), await poses(next)];
    const [was, now] = [a(2), b(2)];
    for (const k of Object.keys(was).filter((k) => /Leg|Knee/.test(k))) expect(now[k], k).toBeCloseTo(was[k]!, 6);
    expect(Math.abs(now.rightArmZ! - was.rightArmZ!) + Math.abs(now.rightArmX! - was.rightArmX!)).toBeGreaterThan(60);
    expect(worst(a(0.9), b(0.9))).toBe(0);
    expect(worst(a(5.8), b(5.8))).toBeLessThan(1e-9);
  });

  it('编辑器和运行时算得一样：两层、只叠一部分、加上去、自带的行走、乱序取帧', async () => {
    let doc = make({ action: 'walk', props: { headY: { keys: [{ t: 0, v: -20 }, { t: 3, v: 30, ease: 'cubicInOut' }], loop: { after: 'pingpong' } }, rightArmX: 10 } });
    doc = over(doc, 'wave', { repeat: 2 });
    doc = over(doc, 'nod', { at: 2, mode: 'add' });
    doc = good(setOverlay(doc, 'p', 1, { parts: ['rightArm', 'head'] }));
    expect(role(doc).overlays!.map((o) => o.slot)).toEqual([1, 2]);
    const at = await poses(doc);
    const layer = resolveDoc(doc).layers[0] as Parameters<typeof poseValue>[0];
    for (const t of TIMES) {
      const seen = at(t);
      for (const p of [...ROTATIONS, ...BENDS]) {
        if (seen[p] === undefined) continue;
        const part = p.slice(0, -1) as 'rightArm';
        const swing = p.endsWith('X') ? playerGait(layer, part, t, ease) * gaitShare(layer, part, t, ease) : 0;
        expect(seen[p], `${p} ${t}`).toBeCloseTo(poseValue(layer, p, t, ease) + swing, 6);
      }
    }
    // 挥手的手臂不再跟着步子摆，另一只照摆
    expect(gaitShare(layer, 'rightArm', 2, ease)).toBe(0);
    expect(gaitShare(layer, 'leftArm', 2, ease)).toBe(1);
  });

  it('关掉、强度为 0、去掉，都和没叠时一样', async () => {
    const doc = walking();
    const next = over(doc, 'wave');
    const base = await poses(doc);
    const zero = structuredClone(next);
    role(zero).props.overlay1 = 0;
    for (const d of [good(setOverlay(next, 'p', 1, { off: true })), zero]) {
      const at = await poses(d);
      for (const t of TIMES) expect(worst(base(t), at(t))).toBe(0);
    }
    const gone = removeOverlay(next, 'p', 1);
    if ('error' in gone) throw new Error(gone.error);
    expect(gone.doc).toEqual(doc);
  });

  it('挪时间时强度的关键帧跟着走；时长绑定到参数时一起伸缩', async () => {
    const doc = good(setOverlay(over(walking(), 'wave'), 'p', 1, { at: 2 }));
    expect(role(doc).props.overlay1).toMatchObject({ keys: [{ t: 2 }, {}, {}, {}] });
    const bound = AnimationDocSchema.parse({ ...doc, duration: { $param: 'len' }, params: [{ key: 'len', type: 'duration', label: { 'zh-CN': 'L', en: 'L' }, default: 6, min: 1, max: 20 }] });
    const [a, b] = [await poses(doc), await poses(bound, { len: 12 })];
    for (const t of TIMES) expect(worst(a(t), b(t * 2))).toBeLessThan(1e-6);
    const twice = resolveDoc(bound, { len: 12 }).layers[0] as Parameters<typeof poseValue>[0];
    expect(poseValue(twice, 'rightArmZ', 5, ease)).toBeCloseTo(b(5).rightArmZ!, 6);
  });
});

describe('T-ANIM-MOVL 合并', () => {
  it.each([
    ['关键帧走路 + 挥手', () => over(walking(), 'wave')],
    ['自带的行走 + 挥手（抵掉手臂的摆动）', () => over(make({ action: 'walk' }), 'wave')],
    ['加上去、强度一直是 0.6', () => {
      const d = over(walking(), 'nod', { mode: 'add' });
      role(d).props.overlay1 = 0.6;
      return d;
    }],
    ['循环的底、没有过渡、停在最后', () => over(make({ props: { rightArmX: { keys: [{ t: 0, v: 0, ease: 'quadInOut' }, { t: 0.7, v: 40 }], loop: { after: 'repeat' } }, headX: { keys: [{ t: 0, v: 5, ease: 'hold' }, { t: 1.4, v: 20 }] } } }), 'wave', { fadeIn: 0, fadeOut: 0 })],
  ])('%s：画面不变，叠加层没有了', async (_name, build) => {
    const doc = build();
    const r = mergeOverlay(doc, 'p', 1, ease);
    const merged = good(r);
    expect(role(merged)).not.toHaveProperty('overlays');
    expect(role(merged).props).not.toHaveProperty('overlay1');
    const [a, b] = [await poses(doc), await poses(merged)];
    for (let t = 0.005; t < 6; t += 0.047) expect(worst(a(t), b(t)), `t=${t.toFixed(3)}`).toBeLessThan(0.35);
  });

  it('合并上面一层时，下面开着的一起合并，关着的留着', async () => {
    let doc = over(walking(), 'wave');
    doc = over(doc, 'nod', { at: 1.2 });
    doc = over(doc, 'laugh', { at: 3 });
    doc = good(setOverlay(doc, 'p', 1, { off: true }));
    const merged = good(mergeOverlay(doc, 'p', 3, ease));
    expect(role(merged).overlays!.map((o) => o.slot)).toEqual([1]);
    const [a, b] = [await poses(doc), await poses(merged)];
    for (let t = 0.02; t < 6; t += 0.061) expect(worst(a(t), b(t))).toBeLessThan(0.35);
  });

  it('做不成时说明原因', () => {
    const doc = over(make(), 'wave');
    expect(addOverlay(doc, 'p', 'none', { at: 0, name: 'x' })).toEqual({ error: 'clip' });
    expect(addOverlay(doc, 'p', 'wave', { at: 0, name: 'x', parts: ['tail'] })).toEqual({ error: 'parts' });
    expect(setOverlay(doc, 'p', 3, {})).toEqual({ error: 'slot' });
    const full = [2, 3, 4].reduce((d) => over(d, 'wave'), doc);
    expect(addOverlay(full, 'p', 'wave', { at: 0, name: 'x' })).toEqual({ error: 'full' });
  });
});
