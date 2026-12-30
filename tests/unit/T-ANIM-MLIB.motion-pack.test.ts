// T-ANIM-MLIB：编排包的跨工程、文件和边界校验。
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMotionPack, writeMotionPack } from '../../apps/desktop/src/main/motion-store';
import { motionClipEnd } from '../../apps/desktop/src/shared/animation/motion-math';
import { insertMotionClip, type MotionRole } from '../../apps/desktop/src/shared/animation/motion-clips';
import { applyMotionPack, makeMotionPack, packTargets } from '../../apps/desktop/src/shared/animation/motion-transfer';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { MOTION_PACK_LIMIT, MotionPackSchema } from '../../apps/desktop/src/shared/motion-pack';
import { easingFn } from '../../packages/ui/src/editor/easing';
import type { EaseEval } from '../../apps/desktop/src/shared/animation/edit';

const ease: EaseEval = (e) => e === undefined || e === 'hold' ? (x) => x : easingFn(e);
const make = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('动作', 'B'), duration: 12, layers });
const actor = (id: string, extra: object = {}) => ({ id, name: 'Actor', type: 'player', action: 'still', props: {}, ...extra });
const from = () => {
  let source = make([
    actor('orig', {
      items: { mainHand: { id: 'minecraft:stick', textures: { stick: 'user:private' } } },
      gaze: { target: 'orig-target' }, ik: { rightFoot: { target: 'orig-target' } },
    }),
    { type: 'null', name: 'Goal', id: 'orig-target', props: {} },
    { type: 'item', name: 'Sword', item: 'minecraft:stick', id: 'orig-item', parent: 'orig', attach: 'rightHand', props: { rotY: 75 } },
  ]);
  for (const [i, name] of ['walk', 'wink', 'offer'].entries()) {
    const next = insertMotionClip(source, 'orig', name, { at: 1 + i * 1.2, name, repeat: i + 2, speed: i + 1, mirror: i === 1 }, ease);
    if ('error' in next) throw new Error(next.error);
    source = next.doc;
  }
  const pack = makeMotionPack(source, 'orig');
  if (!pack) throw new Error('pack');
  return pack;
};
const to = () => make([
  actor('new', { size: 250, props: { rotY: 90 }, items: { mainHand: 'minecraft:apple' } }),
  { id: 'goal', type: 'null', name: 'N', props: {} },
  { id: 'sword', type: 'item', name: 'S', item: 'minecraft:stick', props: { x: 500 } },
  { id: 'locked', type: 'item', name: 'L', locked: true, item: 'minecraft:stick', props: {} },
  { id: 'animated', type: 'item', name: 'A', item: 'minecraft:stick', props: { z: { keys: [{ t: 0, v: 0 }] } } },
  { id: 'group', type: 'group', name: 'G', composite: true, props: {} },
  { id: 'other', type: 'null', name: 'O', parent: 'group', props: {} },
]);

describe('T-ANIM-MLIB 完整编排包', () => {
  it('跨工程平移到播放头，按目标朝向重绑；默认保留装备，不复制源库和贴图引用', () => {
    const pack = from();
    expect(JSON.stringify(pack)).not.toMatch(/orig|private/);
    expect(pack.clips.map((o) => o.at)).toEqual([0, 1.2, 2.4]);
    expect(pack.clips[0]!.contacts).toMatchObject({ left: 0.6 });
    const result = applyMotionPack(to(), 'new', pack, 2, {}, ease);
    if ('error' in result) throw new Error(result.error);
    const doc = AnimationDocSchema.parse(result.doc);
    const role = doc.layers[0] as MotionRole;
    expect(role.items?.mainHand).toBe('minecraft:apple');
    expect(role).not.toHaveProperty('gaze');
    expect(role).not.toHaveProperty('ik');
    expect(role.motionClips![0]!.yaw).toBe(90);
    expect(role.motionClips![1]!).toMatchObject({ at: 3.2, mirror: true, repeat: 3, speed: 2 });
    expect(motionClipEnd(role.motionClips![2]!)).toBeCloseTo(motionClipEnd(pack.clips[2]!) + 2);
    expect(doc.layers[2]).not.toHaveProperty('attach');
  });

  it('明确选择时重绑手持、武器挂点、注视与脚部 IK。跨合成、锁定和带动画的挂件不可覆盖', () => {
    const pack = from();
    const source = to();
    const result = applyMotionPack(source, 'new', pack, 0, { items: true, aims: { gaze: 'goal', rightFoot: 'goal' }, mounts: ['sword'] }, ease);
    if ('error' in result) throw new Error(result.error);
    const doc = AnimationDocSchema.parse(result.doc);
    expect(doc.layers[0]).toMatchObject({ items: { mainHand: 'minecraft:stick' }, ik: { rightFoot: { target: 'goal' } }, gaze: { target: 'goal' } });
    expect(doc.layers[2]).toMatchObject({ parent: 'new', attach: 'rightHand', props: { rotY: 75 } });
    expect(doc.layers[2]!.props).not.toHaveProperty('x');
    expect(packTargets(source, 'new', true).map((l) => l.id)).toEqual(['sword']);
    for (const id of ['locked', 'animated', 'new', 'other', 'gone']) {
      expect(applyMotionPack(source, 'new', pack, 0, { mounts: [id] }, ease)).toEqual({ error: 'binding' });
    }
    expect(applyMotionPack(source, 'new', pack, 0, { aims: { gaze: 'other' } }, ease)).toEqual({ error: 'binding' });
    expect(applyMotionPack(source, 'new', pack, 299, {}, ease)).toEqual({ error: 'range' });
    expect(source).toEqual(to());
  });

  it('仅允许纯数据，文件能往返；错误版本、超预算、隐藏路径均被拒绝', async () => {
    const pack = from();
    const dir = await mkdtemp(join(tmpdir(), 'motion-packs-'));
    try {
      const file = join(dir, 'test.allaymoves');
      expect(await readMotionPack(file)).toEqual({ ok: false, error: 'unreadable' });
      expect(await writeMotionPack(file, pack)).toEqual({ ok: true });
      expect(await readMotionPack(file)).toEqual({ ok: true, pack });
      const clip = pack.clips[0]!;
      for (const broken of [
        { ...pack, path: 'secret' }, { ...pack, formatVersion: 2 }, { ...pack, clips: [{ ...clip, speed: 0 }] },
        { ...pack, clips: [clip, clip] }, { ...pack, clips: [{ ...clip, script: 'x' }] },
        { ...pack, clips: [{ ...clip, tracks: { headX: [] } }] }, { ...pack, clips: [{ ...clip, mask: ['jaw'] }] },
      ]) {
        expect(MotionPackSchema.safeParse(broken).success).toBe(false);
        await writeFile(file, JSON.stringify(broken));
        expect(await readMotionPack(file)).toEqual({ ok: false, error: 'invalid' });
      }
      await truncate(file, MOTION_PACK_LIMIT + 1);
      expect(await readMotionPack(file)).toEqual({ ok: false, error: 'too-large' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
