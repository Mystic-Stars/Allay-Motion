// 引擎真正的玩家骨架（自制的空贴图）：动画测试用它跑运行时，直接量几何，不经过 anchor。
import { createAnchors } from '../../../packages/engine/src/anchor';
import { addLimbBends } from '../../../packages/engine/src/limb-bend';
import { createPlayerModel } from '../../../packages/engine/src/player-model';
import { applySwings } from '../../../packages/engine/src/swing';
import { THREE } from './anim-runtime';

type Object3D = InstanceType<typeof THREE.Object3D>;
export type PlayerRig = ReturnType<typeof playerRig>;

/** 沿上级一层层乘：角色的根自己写 matrix，不走 updateWorldMatrix */
export function worldOf(object: Object3D) {
  const m = new THREE.Matrix4();
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    m.premultiply(o.matrix);
  }
  return m;
}

export function playerRig() {
  let last: Parameters<typeof model.setPose>[0] = {};
  const model = createPlayerModel(new THREE.Texture());
  const anchor = createAnchors(model.object, Object.entries(model.parts), true);
  const bend = addLimbBends(model.parts, model.object);
  const mesh = model.parts.rightArm.children.find((o) => 'geometry' in o) as InstanceType<typeof THREE.Mesh>;
  const P = mesh.geometry.getAttribute('position');
  const ends = Array.from({ length: P.count }, (_, i) => i).filter((i) => Math.abs(P.getY(i) - 10) < 1e-4);
  return {
    handle: { object: model.object, anchor, setPose: (p: Parameters<typeof model.setPose>[0]) => { last = structuredClone(p); model.setPose(p); applySwings(model.object, Object.entries(model.parts), p.swing); bend(p.bends, p.reach); }, idleArms: () => ({ rightArm: [0, 0, 0], leftArm: [0, 0, 0] }) },
    /** 右手掌的中心 */
    palm: () => {
      const sum = new THREE.Vector3();
      for (const i of ends) sum.add(new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i));
      return sum.divideScalar(ends.length).applyMatrix4(worldOf(mesh)).toArray();
    },
    /** 头的正中（模型里在枢轴上方 4 像素）和脸朝的方向（模型里是 −z） */
    face: () => {
      const m = worldOf(model.parts.head);
      const at = new THREE.Vector3(0, -4, 0).applyMatrix4(m);
      return { at, to: new THREE.Vector3(0, -4, -1).applyMatrix4(m).sub(at).normalize() };
    },
    /** 最近一次的姿势 */
    pose: () => last,
    foot: () => new THREE.Vector3(0, 12, 0).applyMatrix4(worldOf(model.parts.leftLeg)).toArray(),
  };
}
