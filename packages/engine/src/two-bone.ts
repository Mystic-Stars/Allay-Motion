// 两段的反向动力学（docs/02-engine.md 2.12.3）：上段绕 a 转、下段绕 b 转，让末端 c 到 goal。余弦定理直接解出来，
// 不迭代、不看上一帧，所以每一刻单独算得出同样的结果。角色的手脚和模型的骨骼共用这一份。
import * as THREE from 'three';

export interface TwoBone {
  /** 下段绕 axis 在 b 处再转多少（弧度，从给进来的 c 算起） */
  bend: number;
  /** 从伸直算起弯了多少（弧度，0 到 maxBend） */
  angle: number;
  /** 下段弯好以后，整条绕 a 转 */
  swing: THREE.Quaternion;
}

/**
 * a、b、c 是现在的三个关节，axis 是弯曲的轴（单位向量；绕它正转是能弯的方向），goal 是末端要去的地方，都在同一个坐标系里。
 * 够不着时伸直指过去，太近时弯到 maxBend。整条从现在的姿势用最短的转法对过去，所以肘和膝大致留在原来的那一侧，pole（弧度）再绕 a → goal 转
 */
export function solveTwoBone(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, axis: THREE.Vector3, goal: THREE.Vector3, pole = 0, maxBend = Math.PI): TwoBone {
  const u = b.clone().sub(a);
  const v = c.clone().sub(b);
  const to = goal.clone().sub(a);
  // |u + R(φ)v|² = d²：把 v 拆成沿轴和垂直轴两部分，得 p cosφ + q sinφ = k
  const along = axis.clone().multiplyScalar(v.dot(axis));
  const flat = v.clone().sub(along);
  const p = u.dot(flat);
  const q = u.dot(new THREE.Vector3().crossVectors(axis, flat));
  const k = (to.lengthSq() - u.lengthSq() - v.lengthSq()) / 2 - u.dot(along);
  const reach = Math.hypot(p, q);
  const angle = reach < 1e-9 ? 0 : Math.min(maxBend, Math.acos(Math.min(1, Math.max(-1, k / reach))));
  const bend = Math.atan2(q, p) + angle;
  const tip = flat.applyAxisAngle(axis, bend).add(along).add(u);
  const swing = new THREE.Quaternion();
  if (tip.lengthSq() > 1e-12 && to.lengthSq() > 1e-12) {
    tip.normalize();
    to.normalize();
    // 正好相反时最短的转法不唯一：固定绕弯曲的轴
    if (tip.dot(to) < -0.999999) swing.setFromAxisAngle(axis, Math.PI);
    else swing.setFromUnitVectors(tip, to);
    if (pole !== 0) swing.premultiply(new THREE.Quaternion().setFromAxisAngle(to, pole));
  }
  return { bend, angle, swing };
}

/** object 所在的坐标系 → node 所在的坐标系（node 在 object 里面；算进 object 自己的变换） */
export function intoParentOf(node: THREE.Object3D, object: THREE.Object3D): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  for (let o = node.parent; o; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    m.premultiply(o.matrix);
    if (o === object) break;
  }
  return m.invert();
}

/** 模板给的 weight：不写是 1，夹在 0–1 */
export const goalWeight = (w: number | undefined): number => (w === undefined ? 1 : Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : 0);
/** 三个都是有限数才算数 */
export const goalPoint = (p: readonly number[] | undefined): THREE.Vector3 | null => (p && [p[0], p[1], p[2]].every(Number.isFinite) ? new THREE.Vector3(p[0], p[1], p[2]) : null);
