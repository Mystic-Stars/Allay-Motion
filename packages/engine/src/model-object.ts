// ctx.resources.model()（docs/model-editor.md）：宿主给的 ModelData（.bbmodel 归一后的样子）和解好的贴图 → ModelHandle。
// 1 格 = 1 单位，模型原点在 object 的原点，y 朝上；文件里朝北（−z）的正面转到 +z，和 player()、entity() 一样。
// 每块骨骼一个 Group，同一块骨骼里同一张贴图的面合成一个网格。材质用实体的那一份，灯光、影子、光影都照实体处理。
import { createModelAnimator, type ModelData } from '@allay/assets';
import type { ModelBoneGoal, ModelHandle, ModelPlayback } from '@allay/template-sdk';
import * as THREE from 'three';
import { createAnchors } from './anchor';
import { applySwings } from './swing';
import { registerLit } from './lighting';
import { facesGeometry, gather, modelTextureId } from './model-geometry';
import { createObjectCopies } from './object-copies';
import { markPaintable } from './paint';
import { createEntityMaterial } from './player-model';
import { makeDataTexture, type EngineResources, type Warn } from './resources';
import { markBone } from './rig';
import { markLayer } from './shaders/scene';
import { goalPoint, goalWeight, intoParentOf, solveTwoBone } from './two-bone';

/** 有没有半透明的像素（全透明的由材质丢掉，不算） */
function translucent(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! >= 26 && rgba[i]! < 250) return true;
  return false;
}

function materialOf(texture: THREE.Texture, mode: ModelData['textures'][number]['mode'], blended: boolean): THREE.Material {
  if (mode === 'default') {
    const m = createEntityMaterial(texture);
    m.transparent = blended;
    return m;
  }
  const additive = mode === 'additive';
  return registerLit(
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, alphaTest: 0.1, transparent: additive || blended, depthWrite: !additive, ...(additive ? { blending: THREE.AdditiveBlending } : {}) }),
    { kind: 'unlit' },
  );
}

export async function createModelHandle(resources: EngineResources, id: string, optional: boolean, warn: Warn, own: (t: THREE.Texture) => void): Promise<ModelHandle | null> {
  const loaded = await resources.model(id);
  if (!loaded) {
    if (optional) return null;
    throw new Error(`model ${id} is not available`);
  }
  const { data } = loaded;
  const animator = createModelAnimator(data);
  const rad = THREE.MathUtils.degToRad;

  const object = new THREE.Group();
  object.name = 'model';
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.scale.setScalar(1 / 16);
  object.add(root);
  const bones = data.bones.map((b) => {
    const g = new THREE.Group();
    g.name = b.name;
    g.rotation.order = 'ZYX';
    markBone(g);
    return g;
  });
  data.bones.forEach((b, i) => (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!));

  const materials = new Map<number, THREE.Material>();
  const material = (index: number): THREE.Material => {
    let m = materials.get(index);
    if (m) return m;
    const image = loaded.images[index];
    if (image) {
      const texture = makeDataTexture(image.width, image.height, image.data);
      own(texture);
      m = materialOf(texture, data.textures[index]!.mode, translucent(image.data));
      markPaintable(m, modelTextureId(index));
    } else m = createEntityMaterial(resources.placeholderTexture());
    materials.set(index, m);
    return m;
  };
  for (const [bone, sets] of gather(data)) {
    for (const [index, f] of sets) {
      const mesh = new THREE.Mesh(facesGeometry(f), material(index));
      // 自发光、加法混合的面通常叠在本体上，后画
      if (index >= 0 && data.textures[index]!.mode !== 'default') mesh.renderOrder = 100 + index;
      (bone >= 0 ? bones[bone]! : root).add(mesh);
    }
  }

  // 末端：骨骼的形状（连同它下面的骨骼，静止时）离轴心最远那一面的中心
  const tips = new Map<number, THREE.Vector3 | null>();
  const tipOf = (i: number): THREE.Vector3 | null => {
    const known = tips.get(i);
    if (known !== undefined) return known;
    const box = new THREE.Box3();
    const add = (o: THREE.Object3D, m: THREE.Matrix4) => {
      if (o instanceof THREE.Mesh) box.union(new THREE.Box3().setFromBufferAttribute((o as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(m));
      for (const child of o.children) {
        const k = bones.indexOf(child as THREE.Group);
        const own = new THREE.Matrix4();
        if (k >= 0) {
          const b = data.bones[k]!;
          own.makeRotationFromEuler(new THREE.Euler(rad(b.rotation[0]), rad(b.rotation[1]), rad(b.rotation[2]), 'ZYX')).setPosition(b.origin[0], b.origin[1], b.origin[2]);
        }
        add(child, m.clone().multiply(own));
      }
    };
    add(bones[i]!, new THREE.Matrix4());
    let tip: THREE.Vector3 | null = null;
    if (!box.isEmpty()) {
      tip = box.getCenter(new THREE.Vector3());
      const axis = ([0, 1, 2] as const).reduce((best, k) => (Math.abs(tip!.getComponent(k)) > Math.abs(tip!.getComponent(best)) ? k : best), 0);
      tip.setComponent(axis, (tip.getComponent(axis) < 0 ? box.min : box.max).getComponent(axis));
    }
    tips.set(i, tip);
    return tip;
  };
  const rootless = new Set<string>();
  /** 自己定了末端的骨骼 */
  const given = new Map<number, THREE.Vector3>();
  // 编辑器打开“够到目标”时，目标点先放在这里（rig.ts）
  data.bones.forEach((b, i) => (bones[i]!.userData.tip = () => (b.parent < 0 ? null : (given.get(i) ?? tipOf(i)))));
  const reach = (name: string, goal: ModelBoneGoal) => {
    const weight = goalWeight(goal.weight);
    const point = goalPoint(goal.point);
    if (!(weight > 0) || !point) return;
    const i = data.bones.findIndex((b) => b.name === name);
    const parent = i < 0 ? -1 : data.bones[i]!.parent;
    // 自定的末端按 object 的方向给，绕竖轴差半圈
    const own = goalPoint(goal.tip);
    if (own && i >= 0) given.set(i, own.set(-own.x, own.y, -own.z));
    const tip = i < 0 ? null : (given.get(i) ?? tipOf(i));
    if (parent < 0 || !tip) {
      if (!rootless.has(name)) warn(`model ${id}: ${JSON.stringify(name)} cannot reach for a goal; it needs a parent bone and a shape`);
      rootless.add(name);
      return;
    }
    const [upper, lower] = [bones[parent]!, bones[i]!];
    const into = intoParentOf(upper, object);
    upper.updateMatrix();
    lower.updateMatrix();
    const a = upper.position.clone();
    const b = lower.position.clone().applyMatrix4(upper.matrix);
    const c = tip.clone().applyMatrix4(lower.matrix).applyMatrix4(upper.matrix);
    const [u, v] = [b.clone().sub(a), c.clone().sub(b)];
    const axis = new THREE.Vector3().crossVectors(u, v);
    if (axis.length() < 0.05 * u.length() * v.length()) {
      // 几乎伸直，看不出往哪边弯：小腿往后，其余往前（模型的正面是 object 的 +z）
      const back = /leg|knee|shin|calf|thigh|foot|腿|膝|脚/i.test(name);
      axis.crossVectors(v, new THREE.Vector3(0, 0, back ? -1 : 1).transformDirection(object.matrix).transformDirection(into));
      if (axis.lengthSq() < 1e-9) axis.set(1, 0, 0);
    }
    axis.normalize();
    const r = solveTwoBone(a, b, c, axis, point.applyMatrix4(into), Number.isFinite(goal.pole) ? rad(goal.pole ?? 0) : 0, rad(170));
    const local = axis.clone().applyQuaternion(upper.quaternion.clone().invert());
    lower.userData.reach = true;
    lower.quaternion.slerp(new THREE.Quaternion().setFromAxisAngle(local, r.bend).multiply(lower.quaternion), weight);
    upper.quaternion.slerp(r.swing.multiply(upper.quaternion), weight);
  };

  // 文件里上级不一定排在下级前面
  const depth = (i: number): number => (data.bones[i]!.parent < 0 ? 0 : 1 + depth(data.bones[i]!.parent));
  const named = data.bones.map((b, i) => ({ entry: [b.name, bones[i]!] as const, depth: depth(i) })).sort((a, b) => a.depth - b.depth).map((b) => b.entry);

  let unknown = false;
  let poses = 0;
  const setPose = (play: ModelPlayback = {}) => {
    poses++;
    const name = play.animation;
    if (name !== undefined && !animator.names.includes(name) && !unknown) {
      unknown = true;
      warn(`model ${id} has no animation named ${JSON.stringify(name)}`);
    }
    const at = name === undefined ? null : animator.clock(name, play.seconds ?? 0, play.loop);
    const pose = name !== undefined && at !== null ? animator.pose(name, at) : null;
    const over = pose !== null && animator.overrides(name!);
    data.bones.forEach((b, i) => {
      const g = bones[i]!;
      const p = pose?.get(i);
      const r = over && p ? [0, 0, 0] : b.rotation;
      const add = play.bones && Object.hasOwn(play.bones, b.name) ? play.bones[b.name] : undefined;
      // 增量按 object 的方向给，文件的坐标绕竖轴差半圈：x、z 反号
      const [mx, my, mz] = add?.position ?? [0, 0, 0];
      const [ax, ay, az] = add?.rotation ?? [0, 0, 0];
      const k = typeof add?.scale === 'object' ? add.scale : [add?.scale ?? 1, add?.scale ?? 1, add?.scale ?? 1];
      g.position.set(b.origin[0] + (p?.position[0] ?? 0) - mx, b.origin[1] + (p?.position[1] ?? 0) + my, b.origin[2] + (p?.position[2] ?? 0) - mz);
      g.rotation.set(rad(r[0]! + (p?.rotation[0] ?? 0) - ax), rad(r[1]! + (p?.rotation[1] ?? 0) + ay), rad(r[2]! + (p?.rotation[2] ?? 0) - az), 'ZYX');
      // 缩成 0 的骨骼藏起来（矩阵不可逆时法线算不出来）
      const s = (p?.scale ?? [1, 1, 1]).map((n, axis) => n * k[axis]!);
      g.visible = s[0] !== 0 && s[1] !== 0 && s[2] !== 0;
      g.scale.set(s[0]!, s[1]!, s[2]!);
    });
    given.clear();
    for (const g of bones) g.userData.reach = false;
    applySwings(object, named, play.swing);
    for (const [bone, goal] of Object.entries(play.reach ?? {})) reach(bone, goal);
  };
  setPose();
  const anchor = createAnchors(object, bones.map((b) => [b.name, b] as const), false);
  const { min, max } = data.bounds;
  return {
    id,
    object: markLayer(object, 'entities'),
    bones: data.bones.map((b) => b.name),
    animations: data.animations.map((a) => ({ name: a.name, length: a.length, loop: a.loop })),
    bounds: { min: [-max[0] / 16, min[1] / 16, -max[2] / 16], max: [-min[0] / 16, max[1] / 16, -min[2] / 16] },
    setPose,
    anchor,
    copies: (n) => createObjectCopies(object, n, `model ${id}`, () => poses),
  };
}
