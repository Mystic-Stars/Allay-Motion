// 关键帧动画（游戏的 KeyframeAnimation、AnimationChannel，26.1.2 反编译核对）：按秒取样，加在部件的初始枢轴、转角上。
// 数值照游戏的写法录：位置是 posVec（模型像素，y 取反成朝下），转角是 degreeVec（度 → 弧度）。
import type { Vec3 } from './box-model';
import type { PartState } from './entity-models';

/** 一个关键帧：时间（秒）、值，以及从上一帧过来时的插值方式（游戏用后一帧的） */
export interface Keyframe {
  t: number;
  v: Vec3;
  interp?: 'linear' | 'catmullrom';
}

export interface KeyframeChannel {
  part: string;
  /** scale 是加在部件缩放上的偏移（游戏的 offsetScale） */
  target: 'position' | 'rotation' | 'scale';
  keys: readonly Keyframe[];
}

export interface KeyframeAnimationDef {
  length: number;
  looping: boolean;
  channels: readonly KeyframeChannel[];
}

/** posVec：游戏的 y 朝上写，模型里 y 朝下 */
export const posVec = (x: number, y: number, z: number): Vec3 => [x, -y, z];
/** degreeVec：度 → 弧度 */
export const degreeVec = (x: number, y: number, z: number): Vec3 => [(x * Math.PI) / 180, (y * Math.PI) / 180, (z * Math.PI) / 180];
/** scaleVec：缩放写成倍数，存的是减 1 的偏移（游戏的 KeyframeAnimations.scaleVec） */
export const scaleVec = (x: number, y: number, z: number): Vec3 => [x - 1, y - 1, z - 1];

const catmullrom = (a: number, p0: number, p1: number, p2: number, p3: number) =>
  0.5 * (2 * p1 + (p2 - p0) * a + (2 * p0 - 5 * p1 + 4 * p2 - p3) * a * a + (3 * p1 - p0 - 3 * p2 + p3) * a * a * a);

/** 一个通道在 s 秒时的值（乘 scale） */
export function sampleChannel(keys: readonly Keyframe[], s: number, scale = 1): Vec3 {
  // 第一个时间 ≥ s 的帧的前一帧（Mth.binarySearch − 1）
  let first = keys.findIndex((k) => s <= k.t);
  if (first < 0) first = keys.length;
  const prev = Math.max(0, first - 1);
  const next = Math.min(keys.length - 1, prev + 1);
  const a = next !== prev ? Math.min(1, Math.max(0, (s - keys[prev]!.t) / (keys[next]!.t - keys[prev]!.t))) : 0;
  const out: [number, number, number] = [0, 0, 0];
  if (keys[next]!.interp === 'catmullrom') {
    const p0 = keys[Math.max(0, prev - 1)]!.v;
    const p1 = keys[prev]!.v;
    const p2 = keys[next]!.v;
    const p3 = keys[Math.min(keys.length - 1, next + 1)]!.v;
    for (let i = 0; i < 3; i++) out[i] = catmullrom(a, p0[i]!, p1[i]!, p2[i]!, p3[i]!) * scale;
  } else {
    const p0 = keys[prev]!.v;
    const p1 = keys[next]!.v;
    for (let i = 0; i < 3; i++) out[i] = (p0[i]! + (p1[i]! - p0[i]!) * a) * scale;
  }
  return out;
}

/** 在 seconds 秒（循环的按长度取余）时把动画加到部件上（ModelPart.offsetPos、offsetRotation） */
export function applyKeyframes(def: KeyframeAnimationDef, seconds: number, parts: Record<string, PartState>, scale = 1): void {
  const s = def.looping ? seconds % def.length : seconds;
  for (const c of def.channels) {
    const p = parts[c.part];
    if (!p) continue;
    const v = sampleChannel(c.keys, s, scale);
    const into = c.target === 'position' ? p.position : c.target === 'rotation' ? p.rotation : (p.scale ??= [1, 1, 1]);
    for (let i = 0; i < 3; i++) into[i] = into[i]! + v[i]!;
  }
}
