// 关节名只用于猜测映射。最终映射按文件内序号保存，同名关节也能手动区分。
import { measureCapture, retargetCapture, type Capture, type CaptureMap } from '@allay/engine/mocap';
import { round } from '../../../../shared/animation/edit';
import { MAX_KEYS, type ClipTracks } from '../../../../shared/animation/schema';
import { CaptureError, type CapturePreview, type CaptureSettings, type CaptureSummary } from './protocol';

function autoMap(names: string[]): CaptureMap {
  const ids = names.map((name) => name.split(/[:|]/).at(-1)!.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(?:mixamorig|armature|bip\d*|def)/, ''));
  const find = (...aliases: string[]) => aliases.map((name) => ids.indexOf(name)).find((i) => i >= 0);
  const mapping: CaptureMap = { root: find('hips', 'pelvis', 'hip', 'root') ?? 0 };
  const head = find('head', 'neck', 'neck1');
  const body = find('upperchest', 'spine3', 'spine03', 'spine2', 'spine02', 'chest', 'spine1', 'spine01', 'spine', 'torso', 'abdomen');
  if (head !== undefined && head !== mapping.root) mapping.head = head;
  if (body !== undefined && body !== mapping.root) mapping.body = body;
  for (const side of ['left', 'right'] as const) {
    const sideJoint = (...parts: string[]) => find(...parts.flatMap((name) => [side + name, side[0]! + name, name + side, name + side[0]!]));
    const arm = sideJoint('upperarm', 'uparm', 'arm', 'humerus', 'shoulder');
    const elbow = sideJoint('forearm', 'lowerarm', 'elbow', 'radius');
    const leg = sideJoint('upleg', 'upperleg', 'thigh', 'femur', 'hip', 'leg');
    const knee = sideJoint('lowerleg', 'knee', 'shin', 'calf', 'tibia', 'leg');
    if (arm !== undefined) mapping[side === 'left' ? 'leftArm' : 'rightArm'] = arm;
    if (arm !== undefined && elbow !== undefined) mapping[side === 'left' ? 'leftElbow' : 'rightElbow'] = elbow;
    if (leg !== undefined) mapping[side === 'left' ? 'leftLeg' : 'rightLeg'] = leg;
    if (leg !== undefined && knee !== undefined && knee !== leg) mapping[side === 'left' ? 'leftKnee' : 'rightKnee'] = knee;
  }
  return mapping;
}

export function captureSummary(capture: Capture): CaptureSummary {
  const { joints, frames, interval } = capture;
  const names = joints.map((joint) => joint.name);
  const mapping = autoMap(names);
  return {
    names, frames, interval,
    defaults: {
      mapping, first: 0, last: frames - 1, movement: 'all', heading: 0, tolerance: 0.4,
      ...measureCapture(joints, mapping),
    },
  };
}

export const HINGES = [
  ['leftArm', 'leftElbow'], ['rightArm', 'rightElbow'],
  ['leftLeg', 'leftKnee'], ['rightLeg', 'rightKnee'],
] as const;

/** 以实际写入工程的秒点衡量逐帧线性插值的最大误差，不按固定间隔丢帧。水平位移共用时刻，转向后不会合并出超限的键。 */
function reduceKeys(times: number[], values: number[][], tolerance: number): number[] {
  const last = times.length - 1;
  if (last === 0) return [0];
  const keep = [0, last];
  const pending: [number, number][] = [[0, last]];
  while (pending.length) {
    const [a, b] = pending.pop()!;
    let worst = tolerance;
    let split = -1;
    for (const track of values) {
      const rate = (track[b]! - track[a]!) / (times[b]! - times[a]!);
      for (let i = a + 1; i < b; i++) {
        const diff = Math.abs(track[i]! - track[a]! - rate * (times[i]! - times[a]!));
        if (diff > worst) {
          worst = diff;
          split = i;
        }
      }
    }
    if (split < 0) continue;
    if (keep.length >= MAX_KEYS) throw new CaptureError('dense');
    keep.push(split);
    pending.push([a, split], [split, b]);
  }
  return keep.sort((a, b) => a - b);
}

export function convertCapture(capture: Capture, settings: CaptureSettings): CapturePreview {
  const { first, last, mapping, tolerance } = settings;
  if (first > last || last >= capture.frames) throw new CaptureError('range');
  const source = Object.values(mapping).filter((v) => v !== undefined);
  if (new Set(source).size !== source.length || source.some((i) => i >= capture.joints.length)) throw new CaptureError('mapping');
  for (const [joint, bend] of HINGES) {
    let index = mapping[bend];
    if (index === undefined) continue;
    while (index >= 0 && index !== mapping[joint]) index = capture.joints[index]!.parent;
    if (index < 0) throw new CaptureError('mapping');
  }
  const raw = retargetCapture(capture, settings);
  const times = Array.from({ length: last - first + 1 }, (_, index) => round(index * capture.interval));
  const tracks: ClipTracks = {};
  let horizontal: number[] | undefined;
  for (const [prop, samples] of Object.entries(raw)) {
    if (samples.some((v) => !Number.isFinite(v) || Math.abs(v) > 100_000)) throw new CaptureError('numbers');
    const location = prop === 'x' || prop === 'y' || prop === 'z';
    if ((location || prop.startsWith('rot')) && samples.every((n) => Math.abs(n) < 1e-6)) continue;
    const limit = location ? tolerance / 400 : tolerance;
    const keep = prop === 'x' || prop === 'z'
      ? horizontal ??= reduceKeys(times, [raw.x!, raw.z!], limit)
      : reduceKeys(times, [samples], limit);
    tracks[prop as keyof ClipTracks] = keep.map((i) => ({ t: times[i]!, v: round(samples[i]!, 6) }));
  }
  if (!Object.keys(tracks).length) throw new CaptureError('empty');
  return { length: times.at(-1)! || round(capture.interval), tracks };
}
