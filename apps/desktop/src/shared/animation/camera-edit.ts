import { cameraPoseAt } from './camera-math';
import { KEY_EPSILON } from './edit';
import { MAX_KEYS, type CameraMotion, type CameraPose, type Perspective } from './schema';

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
