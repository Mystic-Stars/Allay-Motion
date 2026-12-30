// 图层的姿势是静态关节值。镜头、大小、左右朝向、道具和皮肤独立，换动作时不跟着重置。
import { mirrorTracks } from './clips';
import { AXES, BENDS, jointsOf } from './roles';
import type { AnimProp, ClipTracks, Layer } from './schema';

export const COVER_SKINS = ['mystic_stars', 'steve', 'scout', 'azure', 'ember', 'fern', 'gear', 'dusk'] as const;
export type CoverSkin = (typeof COVER_SKINS)[number];
export function coverSkin(id: CoverSkin) {
  return { source: 'preset', texture: `cover:skin/${id}`, model: id === 'mystic_stars' ? 'slim' : 'wide' } as const;
}

export const POSES = {
  wonder: { headX: -12, headY: 16, headZ: 6, leftArmX: -34, leftArmZ: -23, leftElbow: 64, rightArmX: 18, rightArmZ: 15, rightLegZ: 8, leftLegZ: -8 },
  watch: { headX: -18, headY: -12, headZ: 4, rightArmX: 17, rightElbow: 23, leftArmX: -16, leftArmZ: -11, leftLegX: 12, rightLegX: -16, leftLegZ: -8 },
  fight: { headX: 6, headY: -22, rightArmX: 39, rightArmZ: 33, rightElbow: 36, leftArmX: -68, leftArmZ: -31, leftElbow: 39, leftLegX: -47, leftKnee: 36, rightLegX: 39, rightKnee: 10 },
  point: { headY: 23, headX: -11, leftArmX: -106, leftArmZ: -42, leftElbow: 6, rightArmX: 12, rightArmZ: 13, rightElbow: 29, leftLegZ: -12, rightLegZ: 6 },
  jump: { headX: -14, headY: -16, rightArmX: -144, rightArmZ: 18, rightElbow: 12, leftArmX: 42, leftArmZ: -38, leftLegX: -69, leftKnee: 47, rightLegX: 32, rightKnee: 29 },
  sprint: { headX: -18, headY: -18, rightArmX: -52, rightElbow: 54, leftArmX: 75, leftElbow: 30, rightLegX: 26, rightKnee: 59, leftLegX: -73, leftKnee: 34 },
  reach: { headX: -9, headY: 14, leftArmZ: -28, leftArmX: -83, rightArmZ: 24, rightArmX: -58, leftLegX: -28, leftKnee: 27, rightLegX: 39, rightKnee: 15 },
  cheer: { headX: -13, headZ: 9, leftArmX: -152, leftArmZ: 35, rightArmX: -146, rightArmZ: -35, rightLegZ: 21, leftLegZ: -14, leftKnee: 18 },
  balance: { headX: 18, headZ: -10, leftArmZ: -87, rightArmZ: 103, rightLegX: 38, rightKnee: 32, leftKnee: 8, leftLegX: -12 },
  aim: { headX: 9, headY: 35, rightArmX: -81, rightArmZ: 23, rightElbow: 81, leftArmX: -91, leftArmY: 28, rightLegZ: 20, leftLegZ: -30 },
  crouch: { headX: -18, headY: -9, leftArmZ: -18, rightArmZ: 13, rightArmX: -33, rightElbow: 42, leftArmX: -58, leftElbow: 56, rightLegX: -63, rightKnee: 77, leftLegX: -77, leftKnee: 82 },
  wave: { headZ: 10, rightArmX: -138, rightArmZ: -46, rightElbow: 12, leftArmZ: -18, leftArmX: 16, rightLegZ: 6, leftLegZ: -10 },
  mine: { headX: 24, headY: 19, headZ: -9, rightArmX: -156, rightArmY: 14, rightArmZ: -28, rightElbow: 51, leftArmX: -58, leftArmY: -16, leftElbow: 8, rightLegX: 21, rightLegZ: 12, leftLegX: -36, leftLegZ: -15, leftKnee: 43 },
  guard: { headX: 17, headY: -18, headZ: -7, rightArmX: -60, rightArmY: -5, rightArmZ: 35, rightElbow: 85, leftArmX: -75, leftArmY: 12, leftArmZ: -22, leftElbow: 49, rightLegX: -46, rightLegZ: 19, rightKnee: 54, leftLegX: 19, leftLegZ: -16 },
  kick: { headX: 7, headY: 32, headZ: -12, rightArmX: -44, rightArmZ: 38, rightElbow: 84, leftArmX: 8, leftArmZ: -71, leftElbow: 18, rightLegX: -90, rightLegY: 57, rightKnee: 6, leftLegX: 14, leftLegZ: -11, leftKnee: 23 },
  climb: { headX: -35, headY: -17, leftArmX: -166, leftArmY: -14, leftArmZ: 24, rightArmX: -47, rightArmZ: 15, rightElbow: 83, leftLegX: -90, leftLegZ: -24, leftKnee: 108, rightLegX: -5, rightKnee: 21 },
  sit: { headY: -16, headZ: 8, rightArmX: 19, rightArmZ: 13, leftArmX: 23, leftArmZ: -16, rightLegX: -91, rightLegY: 18, rightKnee: 78, leftLegX: -83, leftLegY: -18, leftKnee: 44 },
  fold: { headX: -11, headY: 10, rightArmX: -80, rightArmY: -45, rightArmZ: 70, rightElbow: 70, leftArmX: -50, leftArmY: 55, leftArmZ: -40, leftElbow: 50, rightLegZ: 12, leftLegZ: -11 },
  shrug: { headX: -6, headZ: -17, rightArmX: -14, rightArmY: 60, rightArmZ: 57, rightElbow: 93, leftArmX: -18, leftArmY: -54, leftArmZ: -63, leftElbow: 101, rightLegZ: 7, leftLegZ: -8 },
  dab: { headX: 32, headY: -19, headZ: 17, rightArmX: -9, rightArmZ: 119, leftArmX: -100, leftArmY: 45, leftArmZ: -15, leftElbow: 30, rightLegZ: 29, leftLegZ: -10, leftKnee: 13 },
  salute: { headX: -5, headY: 13, rightArmX: -65, rightArmY: 30, rightArmZ: 45, rightElbow: 95, leftArmZ: -3, rightLegZ: 2, leftLegZ: -2 },
  panic: { headX: 12, headZ: -6, rightArmX: -95, rightArmY: 60, rightArmZ: 20, rightElbow: 85, leftArmX: -93, leftArmY: -62, leftArmZ: -22, leftElbow: 82, rightLegX: -26, rightKnee: 45, rightLegZ: 17, leftLegZ: -18, leftLegX: 12 },
  present: { headY: -32, headZ: 8, leftArmX: -20, leftArmZ: -67, leftElbow: 15, rightArmX: -80, rightArmY: -35, rightArmZ: 45, rightElbow: 50, leftLegX: -25, leftLegZ: -15, rightLegZ: 10 },
} as const satisfies Record<string, Partial<Record<AnimProp, number>>>;

export type CoverPose = keyof typeof POSES;
export const POSE_KEYS = Object.keys(POSES) as CoverPose[];
// 左右对调要覆盖成对的轴，即使预设只写了一侧。根层旋转、表情和握法都不在这里。
export const POSE_JOINTS = [...jointsOf({ type: 'player' }).flatMap((j) => AXES.map((a) => `${j}${a}` as const)), ...BENDS];

type Actor = Extract<Layer, { type: 'player' }>;

/** 不用姿势快捷项覆盖手工做的轨道、链接和 IK。 */
export function staticPose(layer: Actor): boolean {
  if (layer.locked || layer.action === 'walk' || layer.action === 'run' || layer.ik || layer.gaze || layer.overlays?.length || layer.motionClips?.length) return false;
  if (layer.sway && Object.keys(layer.sway).length) return false;
  return POSE_JOINTS.every((key) =>
    (layer.props[key] === undefined || typeof layer.props[key] === 'number') && !layer.links?.[key]);
}

export function poseOf(layer: Actor): CoverPose | 'rest' | undefined {
  if (layer.action !== 'still') return undefined;
  if (!layer.crouch && POSE_JOINTS.every((key) => !layer.props[key])) return 'rest';
  return POSE_KEYS.find((id) => {
    const pose: Partial<Record<AnimProp, number>> = POSES[id];
    return !!layer.crouch === (id === 'crouch') && POSE_JOINTS.every((key) => (layer.props[key] ?? 0) === (pose[key] ?? 0));
  });
}

export function changePose(layer: Actor, pose: CoverPose | 'rest'): void {
  if (!staticPose(layer)) return;
  for (const key of POSE_JOINTS) delete layer.props[key];
  if (pose !== 'rest') Object.assign(layer.props, POSES[pose]);
  layer.action = 'still';
  layer.crouch = pose === 'crouch';
}

/** 和时间轴动作片段共用同一套换侧和转角规则。物品仍在原来的手里。 */
export function mirrorPose(layer: Actor): void {
  if (!staticPose(layer)) return;
  const tracks: ClipTracks = {};
  for (const key of POSE_JOINTS) {
    const v = layer.props[key];
    if (typeof v === 'number') tracks[key] = [{ t: 0, v }];
  }
  const flipped = mirrorTracks(tracks);
  for (const key of POSE_JOINTS) {
    const v = flipped[key]?.[0]?.v;
    if (v === undefined) delete layer.props[key];
    else layer.props[key] = v || 0;
  }
}
