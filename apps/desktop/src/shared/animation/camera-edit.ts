import { cameraPoseAt } from './camera-math';
import { KEY_EPSILON } from './edit';
import { resolveDoc } from './resolve';
import { targetOrigin } from './stage-geometry';
import { MAIN_CAMERA, MAX_KEYS, type AnimationDoc, type CameraMotion, type CameraPose, type Perspective } from './schema';
import { shotCamera } from './shots';

/** 全片的透视镜头（scene 为 null）或某个三维场景自己的镜头 */
export function lensAt(doc: Pick<AnimationDoc, 'camera' | 'layers'>, scene: string | null, cameraId = MAIN_CAMERA): Perspective | null {
  if (!scene) return doc.camera.type === 'perspective' ? doc.camera : null;
  const group = doc.layers.find((l) => l.id === scene);
  return (group?.type === 'group' && shotCamera(group, cameraId)) || null;
}

export function cameraKeyAt(motion: CameraMotion, time: number) {
  let nearest = -1;
  let distance = KEY_EPSILON;
  for (const [i, key] of motion.keys.entries()) {
    const delta = Math.abs(key.t - time);
    if (delta < distance) {
      nearest = i;
      distance = delta;
    }
  }
  return nearest;
}

export function setCameraPose(camera: Perspective, time: number, patch: Partial<CameraPose> = {}): Perspective {
  const motion = camera.motion;
  const pose = motion ? cameraPoseAt(motion, time, {}) : { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: camera.fov };
  if (!motion) return { ...camera, motion: { curve: 'linear', shake: 0, keys: [{ ...pose, ...patch, t: time }] } };
  const i = cameraKeyAt(motion, time);
  const keys = motion.keys.slice();
  if (i >= 0) keys[i] = { ...keys[i]!, ...patch };
  else {
    if (keys.length >= MAX_KEYS) return camera;
    keys.push({ ...pose, ...patch, t: time });
    keys.sort((a, b) => a.t - b.t);
  }
  return { ...camera, motion: { ...motion, keys } };
}

export function removeCameraKey(camera: Perspective, i: number): Perspective {
  const motion = camera.motion;
  if (!motion?.keys[i]) return camera;
  if (motion.keys.length === 1) return { type: 'perspective', fov: camera.fov };
  return { ...camera, motion: { ...motion, keys: motion.keys.filter((_, index) => index !== i) } };
}

export function moveCameraKey(camera: Perspective, i: number, to: number, duration: number, fps: number): Perspective {
  const motion = camera.motion;
  if (!motion?.keys[i] || !Number.isFinite(to)) return camera;
  const keys = motion.keys.slice();
  const min = i ? keys[i - 1]!.t + KEY_EPSILON : 0;
  const max = Math.min(duration, keys[i + 1] ? keys[i + 1]!.t - KEY_EPSILON : duration);
  // 显式输入和标记吸附可以精确到子帧。越界时只向区间内的整帧退让。
  const t = to < min ? Math.ceil(min * fps) / fps : to > max ? Math.floor(max * fps) / fps : to;
  if (t < min || t > max || t === keys[i]!.t) return camera;
  keys[i] = { ...keys[i]!, t };
  return { ...camera, motion: { ...motion, keys } };
}

/** 打开或关掉“跟着目标走”：每个镜头键按那一刻目标的位置换算，键上的画面不变。at 把镜头键的时刻换成主时间轴的（场景自己的镜头用）。没有目标、没有变化时返回 null */
export function setCameraFollow(doc: AnimationDoc, follow: boolean, ease: Parameters<typeof targetOrigin>[2], at = (t: number) => t): Perspective | null {
  const camera = doc.camera;
  if (camera.type !== 'perspective' || !camera.motion?.target || (camera.motion.follow ?? false) === follow) return null;
  const resolved = resolveDoc(doc);
  const sign = follow ? -1 : 1;
  const clamp = (v: number) => Math.min(100000, Math.max(-100000, v));
  const keys = camera.motion.keys.map((k) => {
    const o = targetOrigin(resolved, at(k.t), ease, new Map());
    return o ? { ...k, x: clamp(k.x + sign * o.x), y: clamp(k.y + sign * o.y), z: clamp(k.z + sign * o.z) } : k;
  });
  const { follow: _, ...rest } = camera.motion;
  return { ...camera, motion: { ...rest, keys, ...(follow ? { follow } : {}) } };
}

/** 换跟踪目标：跟随打开时，镜头键按新旧目标的位置换算；去掉目标时跟随、看向偏移一起去掉，镜头留在原来的位置 */
export function setCameraTarget(doc: AnimationDoc, target: string | undefined, ease: Parameters<typeof targetOrigin>[2], at = (t: number) => t): Perspective | null {
  const camera = doc.camera;
  if (camera.type !== 'perspective' || !camera.motion) return null;
  const follow = camera.motion.follow === true;
  const base = (follow ? setCameraFollow(doc, false, ease, at) : null) ?? camera;
  const { target: _, targetOffset, ...motion } = base.motion!;
  if (target === undefined) return { ...base, motion };
  const next: Perspective = { ...base, motion: { ...motion, target, ...(targetOffset ? { targetOffset } : {}) } };
  return follow ? setCameraFollow({ ...doc, camera: next }, true, ease, at) : next;
}
