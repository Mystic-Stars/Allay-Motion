// 只让动作图库接触指定玩家的外观和姿势。样张没有工程脚本、背景、轨道或其他图层。
import { changePose, mirrorPose, poseOf, POSE_JOINTS, POSE_KEYS, staticPose, type CoverPose } from './cover-poses';
import { FACE_PROPS, GRIPS } from './roles';
import { ANIMATION_FORMAT_VERSION, ANIMATION_KIND, AnimationDocSchema, isParamRef, type AnimationDoc, type Layer } from './schema';

export type PosePlayer = Extract<Layer, { type: 'player' }>;
export type PoseChoice = CoverPose | 'rest' | 'custom';
export const GALLERY_POSES = [...POSE_KEYS, 'rest'] as const;

/** 打开时认回已经镜像过的预设。自定的关节也能单独镜像，不需要先选预设。 */
export function currentPose(layer: PosePlayer): { pose: PoseChoice; mirror: boolean } {
  const pose = poseOf(layer);
  if (pose) return { pose, mirror: false };
  const flipped = { ...layer, props: { ...layer.props } };
  mirrorPose(flipped);
  const other = poseOf(flipped);
  return other ? { pose: other, mirror: true } : { pose: 'custom', mirror: false };
}

export function setCoverPose(layer: PosePlayer, pose: PoseChoice, mirror: boolean): void {
  if (!staticPose(layer)) return;
  if (pose !== 'custom') changePose(layer, pose);
  if (mirror) mirrorPose(layer);
}

/** 按参数默认值取皮肤、表情和握法，保留本机装备与纹理。镜头只用于看姿势，不写回工程。 */
export function poseSample(layer: PosePlayer, params: AnimationDoc['params'], pose: PoseChoice, mirror: boolean, yaw = 26): AnimationDoc {
  const value = (v: unknown) => isParamRef(v) ? params.find((p) => p.key === v.$param)?.default : v;
  const props: PosePlayer['props'] = { rotY: yaw };
  for (const k of [...POSE_JOINTS, ...GRIPS, ...FACE_PROPS]) {
    const v = value(layer.props[k]);
    if (typeof v === 'number') props[k] = v;
  }
  const { skin, name, items, armor, cape, textures, expression, elytraSpread, crouch } = layer;
  const chest = typeof armor?.chest === 'object' ? armor.chest.material : armor?.chest;
  const equipped = items?.mainHand || items?.offHand || chest === 'elytra';
  const sample = AnimationDocSchema.parse({
    kind: ANIMATION_KIND, formatVersion: ANIMATION_FORMAT_VERSION, name, duration: 1, cover: { t: 0 },
    layers: [
      { id: 'stage', name, type: 'group', composite: true, scene3d: true, camera: { type: 'perspective', fov: 20 },
        look: { edge: { width: 4 }, shine: {} }, props: { edge: 0.7, shine: 1 } },
      { id: 'fill', parent: 'stage', name, type: 'light', kind: 'ambient', color: '#D5E6FF', props: { intensity: 0.74 } },
      { id: 'key', parent: 'stage', name, type: 'light', kind: 'directional', color: '#FFF2E2', props: { rotX: 52, rotY: -24, intensity: 1.22 } },
      { id: 'rim', parent: 'stage', name, type: 'light', kind: 'directional', color: '#86E5FF', props: { rotX: -71, rotY: 31, intensity: 1.95 } },
      { id: 'player', parent: 'stage', type: 'player', name, skin: value(skin), items, armor, cape, textures, expression, elytraSpread,
        size: equipped ? 385 : 470, action: 'still', crouch, props },
    ],
  });
  const actor = sample.layers.at(-1);
  if (actor?.type === 'player') {
    setCoverPose(actor, pose, mirror);
    actor.props.y = actor.crouch ? 66 : pose === 'sit' ? -82 : 0;
  }
  return sample;
}
