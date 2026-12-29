// 本地动作捕捉导入专用。只用 Three.js 的数学类型，完成后留给工程的都是普通角度和位移。
// BVH 的每个关节继承祖先的变换。玩家各部件则平行挂在模型下，不能直接复制局部欧拉角。
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

type Axis = 'X' | 'Y' | 'Z';
export type CaptureChannel = `${Axis}position` | `${Axis}rotation`;
export interface CaptureJoint {
  name: string;
  parent: number;
  offset: [number, number, number];
  end?: [number, number, number];
  channels: CaptureChannel[];
}
export interface Capture {
  joints: CaptureJoint[];
  frames: number;
  interval: number;
  values: Float64Array;
}
const LIMBS = [
  ['rightArm', 'rightElbow', -1], ['leftArm', 'leftElbow', -1],
  ['rightLeg', 'rightKnee', 1], ['leftLeg', 'leftKnee', 1],
] as const;
type Part = 'head' | 'body' | typeof LIMBS[number][0 | 1];
export type CaptureMap = { root: number } & Partial<Record<Part, number>>;
export interface CaptureOptions {
  mapping: CaptureMap;
  first: number;
  last: number;
  up: 'Y' | 'Z';
  heading: number;
  scale: number;
  movement: 'all' | 'vertical' | 'none';
}
const RAD = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const AXES = { X, Y, Z };
const MODEL = new Quaternion().setFromAxisAngle(X, Math.PI);
const EPS = 1e-8;

/** 静止时各枢轴的位置，以及一段骨骼伸向哪里。前臂、小腿优先用手腕、脚踝，末端也可以是 End Site。 */
function restOf(joints: CaptureJoint[]) {
  const positions: Vector3[] = [];
  const next = joints.map(() => -1);
  for (const [i, joint] of joints.entries()) {
    const p = new Vector3(...joint.offset);
    if (joint.parent >= 0) {
      const prefer = /hand|wrist|ankle|foot/i.test(joint.name);
      if ((prefer || next[joint.parent] === -1) && p.lengthSq() > EPS) next[joint.parent] = i;
      p.add(positions[joint.parent]!);
    }
    positions.push(p);
  }
  const direction = (i: number, child = next[i]!) => child >= 0
    ? positions[child]!.clone().sub(positions[i]!)
    : new Vector3(...(joints[i]!.end ?? [0, 0, 0]));
  return { positions, next, direction };
}

/** 用腿长估计单位。角色大腿和小腿合计 12 个模型像素，即 0.75 格。 */
export function measureCapture(joints: CaptureJoint[], mapping: CaptureMap): Pick<CaptureOptions, 'up' | 'scale'> {
  const { positions, direction } = restOf(joints);
  const above = mapping.head ?? mapping.body;
  const below = mapping.leftKnee ?? mapping.rightKnee;
  const vertical = positions[above ?? mapping.root]!.clone().sub(positions[below ?? mapping.root]!);
  const up = Math.abs(vertical.z) > Math.abs(vertical.y) ? 'Z' : 'Y';
  const lengths: number[] = [];
  for (const [part, bend, sign] of LIMBS) {
    const a = mapping[part];
    const b = mapping[bend];
    if (sign === -1 || a === undefined || b === undefined) continue;
    const upper = direction(a, b).length();
    const lower = direction(b).length();
    if (upper > EPS) lengths.push(upper + (lower || upper));
  }
  const height = above !== undefined ? positions[above]!.distanceTo(positions[mapping.root]!) : 0;
  const scale = lengths.length ? (0.75 * lengths.length) / lengths.reduce((a, b) => a + b, 0) : height > EPS ? 0.75 / height : 0.01;
  return { up, scale: Math.min(1000, Math.max(0.000001, Number(scale.toPrecision(6)))) };
}

/** 欧拉角有两组等价解，跨过 ±180° 或俯仰 90° 时选离上一帧近的一组，避免线性插值倒转一圈。 */
function angles(q: Quaternion, order: 'ZYX' | 'YXZ', previous: Vector3): Vector3 {
  const e = new Euler().setFromQuaternion(q, order);
  const a = new Vector3(e.x / RAD, e.y / RAD, e.z / RAD);
  // 恰好到奇点时，Three.js 把其中一轴归零。沿用前一帧的自由轴，并把等效角度补回另一轴。
  if (order === 'ZYX' && 90 - Math.abs(a.y) < 1e-5) {
    a.x = previous.x;
    a.z += Math.sign(a.y) * a.x;
  } else if (order === 'YXZ' && 90 - Math.abs(a.x) < 1e-5) {
    a.z = previous.z;
    a.y += Math.sign(a.x) * a.z;
  }
  const b = new Vector3(order === 'YXZ' ? 180 - a.x : 180 + a.x, order === 'ZYX' ? 180 - a.y : 180 + a.y, a.z + 180);
  for (const v of [a, b]) for (const k of ['x', 'y', 'z'] as const) v[k] += 360 * Math.round((previous[k] - v[k]) / 360);
  return previous.distanceToSquared(a) <= previous.distanceToSquared(b) ? a : b;
}

/** 输入已由导入端校验。先按文件声明的通道顺序求出空间姿势，再转到角色坐标，保留原始采样点。 */
export function retargetCapture(capture: Capture, options: CaptureOptions): Record<string, number[]> {
  const { joints, values } = capture;
  const { first, last, mapping, movement, scale, heading } = options;
  const rest = restOf(joints);
  const up = new Quaternion().setFromAxisAngle(X, options.up === 'Z' ? -Math.PI / 2 : 0);
  // 静止骨架的左侧应指向角色的 +X。只消除坐标系的差异，保留动作本身的转身。
  for (const [left, right] of [[mapping.leftLeg, mapping.rightLeg], [mapping.leftArm, mapping.rightArm]]) {
    if (left === undefined || right === undefined) continue;
    const side = rest.positions[left]!.clone().sub(rest.positions[right]!).applyQuaternion(up);
    if (Math.hypot(side.x, side.z) < EPS) continue;
    up.premultiply(new Quaternion().setFromAxisAngle(Y, Math.atan2(side.z, side.x)));
    break;
  }
  const headingQ = new Quaternion().setFromAxisAngle(Y, heading * RAD).multiply(up);
  const undoUp = up.clone().invert();
  // 模型自身 Y 朝下、正面 −Z；整个图层 Y 朝上、正面 +Z。
  const model = MODEL.clone().multiply(up);
  const undoModel = model.clone().invert();
  const p = joints.map(() => new Vector3());
  const r = joints.map(() => new Quaternion());
  const delta = new Quaternion();
  const origin = new Vector3();
  const tracks: Record<string, number[]> = {};
  const put = (name: string, value: number) => (tracks[name] ??= []).push(value);
  const previous = new Map<string, Vector3>();
  const write = (name: string, q: Quaternion) => {
    const e = angles(q, name === 'rot' ? 'YXZ' : 'ZYX', previous.get(name) ?? new Vector3());
    previous.set(name, e);
    put(name + 'X', e.x);
    put(name + 'Y', e.y);
    put(name + 'Z', e.z);
  };
  const width = values.length / capture.frames;
  let cursor = first * width;
  for (let f = first; f <= last; f++) {
    for (const [i, joint] of joints.entries()) {
      const position = p[i]!.set(...joint.offset);
      const rotation = r[i]!.identity();
      for (const channel of joint.channels) {
        const axis = AXES[channel[0] as Axis];
        const value = values[cursor++]!;
        if (channel.endsWith('position')) position.addScaledVector(axis, value);
        else rotation.multiply(delta.setFromAxisAngle(axis, value * RAD));
      }
      if (joint.parent >= 0) {
        position.applyQuaternion(r[joint.parent]!).add(p[joint.parent]!);
        rotation.premultiply(r[joint.parent]!);
      }
    }
    const root = r[mapping.root]!;
    write('rot', headingQ.clone().multiply(root).multiply(undoUp));
    if (f === first) origin.copy(p[mapping.root]!);
    const d = p[mapping.root]!.clone().sub(origin).applyQuaternion(headingQ).multiplyScalar(scale);
    if (movement !== 'none') put('y', d.y);
    if (movement === 'all') { put('x', d.x); put('z', d.z); }
    const local = model.clone().multiply(root.clone().invert());
    const orient = (i: number) => local.clone().multiply(r[i]!).multiply(undoModel);
    const direction = (i: number, child = rest.next[i]!) => (child >= 0
      ? p[child]!.clone().sub(p[i]!)
      : rest.direction(i).applyQuaternion(r[i]!)).applyQuaternion(local).normalize();
    for (const part of ['body', 'head'] as const) {
      const i = mapping[part];
      if (i !== undefined) write(part, orient(i));
    }
    for (const [part, bend, sign] of LIMBS) {
      const i = mapping[part];
      if (i === undefined) continue;
      const j = mapping[bend];
      const upper = direction(i, j);
      const neutral = rest.direction(i, j).applyQuaternion(model).normalize();
      // 用骨段方向校正 T 姿、A 姿。在手脚伸直时保留源关节的扭转，避免凭噪声猜弯曲平面。
      const q = orient(i);
      if (neutral.lengthSq() > EPS) q.multiply(new Quaternion().setFromUnitVectors(Y, neutral));
      if (upper.lengthSq() > EPS) q.premultiply(new Quaternion().setFromUnitVectors(Y.clone().applyQuaternion(q), upper));
      if (j !== undefined) {
        const lower = direction(j);
        // 有的文件在肘、膝后没有末端。假定它延续上段的静止方向，再施加下段自身的转动。
        if (lower.lengthSq() < EPS) lower.copy(neutral).applyQuaternion(orient(j));
        let angle = 0;
        if (upper.lengthSq() > EPS && lower.lengthSq() > EPS) {
          angle = upper.angleTo(lower) / RAD;
          const normal = lower.addScaledVector(upper, -lower.dot(upper)).multiplyScalar(sign);
          if (angle > 1 && normal.lengthSq() > EPS) {
            const z = normal.normalize();
            const x = upper.clone().cross(z);
            const plane = new Matrix4().makeBasis(x, upper, z);
            q.slerp(new Quaternion().setFromRotationMatrix(plane), Math.min(1, (angle - 1) / 5));
          }
        }
        put(bend, Math.min(150, angle));
      }
      write(part, q);
    }
  }
  return tracks;
}
