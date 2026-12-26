import { beforeAll, describe, expect, it } from 'vitest';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { applyGalleryPose } from '../../apps/desktop/src/renderer/features/cover/CoverPoseGallery';
import { initI18n, resources, SUPPORTED_LANGUAGES } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, redo, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { currentPose, GALLERY_POSES, poseSample, setCoverPose } from '../../apps/desktop/src/shared/animation/cover-pose-gallery';
import { changePose, mirrorPose, POSE_JOINTS, poseOf, staticPose } from '../../apps/desktop/src/shared/animation/cover-poses';
import { AnimationDocSchema, LayerSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { THREE } from './helpers/anim-runtime';
import { playerRig } from './helpers/player-rig';

const skin = { source: 'user', model: 'slim', id: 'c'.repeat(64) } as const;
const items = { mainHand: { id: 'minecraft:diamond_sword', enchanted: true }, offHand: 'minecraft:shield' };
const armor = { chest: 'diamond', head: 'iron' };
const player = (fields: object = {}) => {
  const l = LayerSchema.parse({
    id: 'hero', name: '演员', type: 'player', skin, armor, items, action: 'still', size: 335,
    props: { x: 42, rotY: -39, mainHandRotZ: 18, offHandScale: 1.3, smile: 0.3 }, ...fields,
  });
  if (l.type !== 'player') throw new Error('player expected');
  return l;
};

beforeAll(async () => { await initI18n('en'); });

describe('T-COVER-21 动作图库', () => {
  it('24 个姿势互不重复，左右对调再对调还原原动作，站立会清掉下蹲和关节', () => {
    expect(GALLERY_POSES).toHaveLength(24);
    for (const pose of GALLERY_POSES) {
      for (const lang of SUPPORTED_LANGUAGES) expect(resources[lang].translation.cover.poses[pose]).toBeTruthy();
      const layer = player();
      changePose(layer, 'crouch');
      changePose(layer, pose);
      expect(poseOf(layer)).toBe(pose);
      const original = structuredClone(layer);
      mirrorPose(layer);
      expect(currentPose(layer)).toEqual({ pose, mirror: pose !== 'rest' });
      mirrorPose(layer);
      expect(layer).toEqual(original);
      changePose(layer, 'rest');
      expect(layer).toEqual(player());
    }
  });

  it('用引擎玩家骨架核对空手样张，三种预览角度都能看到完整的四肢和头部', () => {
    const rig = playerRig().handle;
    const joints = ['head', 'body', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;
    const height = 1080 * 9 / 8;
    const distance = height / 2 / Math.tan(Math.PI / 18);
    for (const pose of GALLERY_POSES) for (const yaw of [0, 26, 158]) {
      const sample = poseSample(player({ items: undefined, armor: undefined }), [], pose, false, yaw);
      const actor = sample.layers.find((l) => l.type === 'player')!;
      const n = (key: keyof typeof actor.props) => Number(actor.props[key] ?? 0);
      const parts = Object.fromEntries(joints.map((j) => [j, { x: n(`${j}X`), y: n(`${j}Y`), z: n(`${j}Z`) }]));
      rig.setPose({ parts, bodyYaw: -yaw, crouch: actor.crouch, bends: {
        leftKnee: n('leftKnee'), rightKnee: n('rightKnee'), leftElbow: n('leftElbow'), rightElbow: n('rightElbow'),
      } });
      rig.object.position.y = n('y') - Number(actor.size);
      rig.object.scale.setScalar(Number(actor.size));
      const box = new THREE.Box3().setFromObject(rig.object, true);
      const scale = distance / (distance - box.max.z);
      expect(Math.max(-box.min.x, box.max.x) * scale, pose).toBeLessThan(540);
      expect(Math.max(-box.min.y, box.max.y) * scale, pose).toBeLessThan(height / 2);
    }
  });

  it('自定姿势镜像时换侧、转角变号，主副手、握法、皮肤、装备与朝向不动', () => {
    const l = player();
    Object.assign(l.props, { headY: 20, bodyZ: -8, rightArmX: -60, rightArmY: 6, rightArmZ: 8, rightElbow: 39, leftKnee: 82 });
    expect(currentPose(l)).toEqual({ pose: 'custom', mirror: false });
    setCoverPose(l, 'custom', true);
    expect(l).toMatchObject({ skin, armor, items, props: {
      ...player().props, headY: -20, bodyZ: 8, leftArmX: -60, leftArmY: -6, leftArmZ: -8, leftElbow: 39, rightKnee: 82,
    } });
    expect(l.props.rightArmX).toBeUndefined();
    expect(l.props.leftKnee).toBeUndefined();
  });

  it('选姿势和镜像都不能覆盖锁定、动作轨、链接、绑定、走跑、目标或动作叠加层', () => {
    for (const fields of [
      { locked: true }, { action: 'walk' }, { action: 'run' }, { ik: { rightHand: {} } }, { gaze: {} },
      { sway: { leftArm: {} } },
      { props: { leftArmX: { keys: [{ t: 0, v: 30 }] } } }, { props: { rightLegY: { $param: 'theta' } } },
      { links: { bodyX: { source: 'source', prop: 'rotX' } } },
      { overlays: [{ name: '动作', at: 0, length: 1, slot: 1, tracks: { headX: [{ t: 0, v: 2 }] } }] },
    ]) {
      const layer = player(fields);
      const before = structuredClone(layer);
      expect(staticPose(layer)).toBe(false);
      changePose(layer, 'kick');
      mirrorPose(layer);
      expect(layer).toEqual(before);
    }
  });

  it('新玩家可以从待机变成静态姿势；锁定上级后禁止修改，历史也不动', () => {
    const project = useProjectStore.getState;
    const layer = player({ action: 'idle', parent: 'locked-group' });
    changePose(layer, 'salute');
    expect(layer.action).toBe('still');
    const parent = { id: 'locked-group', name: '锁定组', type: 'group', locked: true, props: {} };
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('封面'), layers: [parent, layer], cover: { t: 0 } });
    project().reset({ template: sourceFromDoc(draftRef(), doc), name: doc.name, handle: null });
    clearHistory();
    expect(applyGalleryPose('hero', project().revision, 'dab', true)).toBe(false);
    expect(project().template!.animation!.doc).toEqual(doc);
    expect(undoInfo().undo).toBeNull();
  });

  it('样张复用当前角色的外观和握法，解析绑定皮肤，不带入任何工程脚本和外部引用', () => {
    const source = player({ skin: { $param: 'avatar' }, parent: 'company', matte: { source: 'cutout' }, from: 2, to: 3 });
    const original = structuredClone(source);
    for (const pose of GALLERY_POSES) {
      const sample = poseSample(source, [{ key: 'avatar', type: 'skin', label: '皮肤', default: skin }], pose, true, 158);
      expect(sample.script).toBeUndefined();
      expect(sample.params).toEqual([]);
      expect(sample.layers[0]).toMatchObject({ type: 'group', scene3d: true, camera: { type: 'perspective' } });
      const actor = sample.layers.find((l) => l.type === 'player')!;
      expect(actor).toMatchObject({ parent: 'stage', skin, items, armor, props: { rotY: 158, mainHandRotZ: 18, offHandScale: 1.3 } });
      expect(actor.matte).toBeUndefined();
      expect(actor.from).toBeUndefined();
      const expected = player();
      setCoverPose(expected, pose, true);
      for (const k of POSE_JOINTS) expect(actor.props[k]).toEqual(expected.props[k]);
      expect(parseAnimation(serializeAnimation(sample))).toEqual({ ok: true, doc: sample });
    }
    expect(source).toEqual(original);
  });

  it('确认镜像和姿势只记一步撤销，保留原文档脚本和位置关键帧，旧快照不能覆盖后续编辑', () => {
    const project = useProjectStore.getState;
    const l = player();
    l.props.x = { keys: [{ t: 0, v: 5 }, { t: 0.5, v: 17 }] };
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('封面'), layers: [l], cover: { t: 0.5 }, script: { code: 'const x = 1;' } });
    project().reset({ template: sourceFromDoc(draftRef(), doc), name: doc.name, handle: null });
    clearHistory();
    const revision = project().revision;
    expect(applyGalleryPose('hero', revision, 'wave', true)).toBe(true);
    expect(applyGalleryPose('hero', revision, 'jump', false)).toBe(false);
    const changed = project().template!.animation!.doc;
    expect(changed.script).toEqual(doc.script);
    expect(changed.layers[0]).toMatchObject({ skin, armor, items, props: { ...l.props, leftArmX: -138, leftArmZ: 46 } });
    expect(undoInfo().undo?.labelKey).toBe('cover.poseGallery.apply');
    undo();
    expect(project().template!.animation!.doc).toEqual(doc);
    expect(undoInfo().undo).toBeNull();
    redo();
    expect(project().template!.animation!.doc).toEqual(changed);
  });
});
