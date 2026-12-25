// 部位现在在哪里（docs/02-engine.md 2.12.3）：角色的部件、模型的骨骼在 setPose 之后的位置和朝向，给挂在上面的东西用。
// 顺着部件一层层乘到 object，所以弯肘弯膝、步态、蹲下、手脚目标都算在里面。只读，不改姿势。
import type { AnchorAt } from '@allay/template-sdk';
import * as THREE from 'three';

interface Spot {
  node: THREE.Object3D;
  /** 静止时朝向和大小的逆：乘上它以后，静止姿势里的朝向就是 object 自己的 */
  rest: THREE.Matrix4;
  points: Record<AnchorAt, THREE.Vector3>;
}

/** node 的坐标 → object 的父坐标 */
function chain(node: THREE.Object3D, object: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  out.identity();
  for (let o: THREE.Object3D | null = node; o; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    out.premultiply(o.matrix);
    if (o === object) break;
  }
  return out;
}

/** 部件自己的形状，静止时。只看直接挂着的网格；first 时每个网格只取第一个长方体（后面的是鼓出去一圈的外套） */
function shapeOf(node: THREE.Object3D, first: boolean): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const o of node.children) {
    if (!(o instanceof THREE.Mesh)) continue;
    const at = (o as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
    for (let i = 0; i < (first ? Math.min(24, at.count) : at.count); i++) box.expandByPoint(v.fromBufferAttribute(at, i));
    if (first) break;
  }
  return box;
}

/**
 * 在静止姿势时调用一次（四肢切开以前），返回随时能问的函数。
 * 不认识的部位返回 null
 */
export function createAnchors(object: THREE.Object3D, parts: Iterable<readonly [string, THREE.Object3D]>, first: boolean): (part: string, at?: AnchorAt, out?: THREE.Matrix4) => THREE.Matrix4 | null {
  const spots = new Map<string, Spot>();
  for (const [name, node] of parts) {
    if (spots.has(name)) continue;
    const rest = chain(node, object, new THREE.Matrix4()).setPosition(0, 0, 0);
    if (Math.abs(rest.determinant()) < 1e-12) rest.identity();
    else rest.invert();
    const box = shapeOf(node, first);
    const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    const end = center.clone();
    const under = center.clone();
    if (!box.isEmpty()) {
      const axis = ([0, 1, 2] as const).reduce((best, k) => (Math.abs(center.getComponent(k)) > Math.abs(center.getComponent(best)) ? k : best), 0);
      end.setComponent(axis, (center.getComponent(axis) < 0 ? box.min : box.max).getComponent(axis));
      const down = new THREE.Vector3(0, -1, 0).applyMatrix4(rest);
      const low = ([0, 1, 2] as const).reduce((best, k) => (Math.abs(down.getComponent(k)) > Math.abs(down.getComponent(best)) ? k : best), 1);
      under.setComponent(low, (down.getComponent(low) < 0 ? box.min : box.max).getComponent(low));
    }
    spots.set(name, { node, rest, points: { pivot: new THREE.Vector3(), center, end, under } });
  }
  const point = new THREE.Vector3();
  return (part, at = 'pivot', out = new THREE.Matrix4()) => {
    const spot = spots.get(part);
    if (!spot) return null;
    // 弯起来的手臂和腿：末端在下半截上（limb-bend.ts）
    const node = (at === 'end' && spot.node.children.find((o) => o.name === 'lower')) || spot.node;
    chain(node, object, out);
    point.copy(spot.points[at] ?? spot.points.pivot).applyMatrix4(out);
    return out.setPosition(0, 0, 0).multiply(spot.rest).setPosition(point);
  };
}
