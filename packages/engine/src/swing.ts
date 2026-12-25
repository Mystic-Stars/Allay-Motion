// 部件被甩开（docs/02-engine.md 2.12.3）：在姿势都摆好以后，让一块部件或骨骼绕自己的关节再转一点。
// 转动按 object 的父坐标给（和 anchor 量出来的是同一套方向），所以不用管部件自己的朝向。
import type { PartSwings } from '@allay/template-sdk';
import * as THREE from 'three';
import { intoParentOf } from './two-bone';

const axis = new THREE.Vector3();
const turn = new THREE.Quaternion();

/** parts 从上级到下级排好：上级转了，下级跟着一起转，再加自己的 */
export function applySwings(object: THREE.Object3D, parts: Iterable<readonly [string, THREE.Object3D]>, swings: PartSwings | undefined): void {
  if (!swings) return;
  for (const [name, node] of parts) {
    const v = Object.hasOwn(swings, name) ? swings[name] : undefined;
    if (!v || !v.every(Number.isFinite)) continue;
    const angle = Math.hypot(...v);
    if (angle < 1e-6) continue;
    const into = intoParentOf(node, object);
    // 翻转过的坐标里，转动的方向也要反过来
    axis.set(...v).transformDirection(into).multiplyScalar(into.determinant() < 0 ? -1 : 1);
    node.quaternion.premultiply(turn.setFromAxisAngle(axis, THREE.MathUtils.degToRad(angle)));
  }
}
