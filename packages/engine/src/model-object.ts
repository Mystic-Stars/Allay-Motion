// ctx.resources.model()（docs/model-editor.md 5）：宿主给的 ModelData（.bbmodel 归一后的样子）和解好的贴图 → ModelHandle。
// 1 格 = 1 单位，模型原点在 object 的原点，y 朝上；文件里朝北（−z）的正面转到 +z，和 player()、entity() 一样。
// 每块骨骼一个 Group，同一块骨骼里同一张贴图的面合成一个网格。材质用实体的那一份，灯光、影子、光影都照实体处理。
import { createModelAnimator, rotateZyx, type ModelData } from '@allay/assets';
import type { ModelHandle, ModelPlayback } from '@allay/template-sdk';
import * as THREE from 'three';
import { registerLit } from './lighting';
import { createEntityMaterial } from './player-model';
import { makeDataTexture, type EngineResources, type Warn } from './resources';
import { markLayer } from './shaders/scene';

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

type Triple = [number, number, number];
type Faces = { pos: number[]; nor: number[]; uv: number[]; idx: number[] };

/** 骨骼 → 贴图 → 合好的面；元素自己的平移、旋转、缩放直接算进顶点 */
function gather(data: ModelData): Map<number, Map<number, Faces>> {
  const bones = new Map<number, Map<number, Faces>>();
  for (const p of data.parts) {
    let sets = bones.get(p.bone);
    if (!sets) bones.set(p.bone, (sets = new Map()));
    for (const f of p.faces) {
      let g = sets.get(f.texture);
      if (!g) sets.set(f.texture, (g = { pos: [], nor: [], uv: [], idx: [] }));
      const base = g.pos.length / 3;
      f.points.forEach((q, i) => {
        const at = rotateZyx(q.map((v, k) => v * p.scale[k]!) as Triple, p.rotation);
        g.pos.push(at[0] + p.origin[0], at[1] + p.origin[1], at[2] + p.origin[2]);
        const n = rotateZyx(f.normals[i]!.map((v, k) => v / (p.scale[k] || 1)) as Triple, p.rotation);
        const len = Math.hypot(...n) || 1;
        g.nor.push(n[0] / len, n[1] / len, n[2] / len);
        // 引擎的贴图第一行在 v = 1（数据在 CPU 上翻过）
        g.uv.push(f.uv[i]![0], 1 - f.uv[i]![1]);
      });
      for (let i = 1; i + 1 < f.points.length; i++) g.idx.push(base, base + i, base + i + 1);
    }
  }
  return bones;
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
    } else m = createEntityMaterial(resources.placeholderTexture());
    materials.set(index, m);
    return m;
  };
  for (const [bone, sets] of gather(data)) {
    for (const [index, f] of sets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(f.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(f.uv, 2));
      g.setIndex(f.idx);
      const mesh = new THREE.Mesh(g, material(index));
      // 自发光、加法混合的面通常叠在本体上，后画
      if (index >= 0 && data.textures[index]!.mode !== 'default') mesh.renderOrder = 100 + index;
      (bone >= 0 ? bones[bone]! : root).add(mesh);
    }
  }

  let unknown = false;
  const setPose = (play: ModelPlayback = {}) => {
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
      g.position.set(b.origin[0] + (p?.position[0] ?? 0), b.origin[1] + (p?.position[1] ?? 0), b.origin[2] + (p?.position[2] ?? 0));
      g.rotation.set(rad(r[0]! + (p?.rotation[0] ?? 0)), rad(r[1]! + (p?.rotation[1] ?? 0)), rad(r[2]! + (p?.rotation[2] ?? 0)), 'ZYX');
      // 缩成 0 的骨骼藏起来（矩阵不可逆时法线算不出来）
      const s = p?.scale ?? [1, 1, 1];
      g.visible = s[0] !== 0 && s[1] !== 0 && s[2] !== 0;
      g.scale.set(s[0]!, s[1]!, s[2]!);
    });
  };
  setPose();
  const { min, max } = data.bounds;
  return {
    id,
    object: markLayer(object, 'entities'),
    bones: data.bones.map((b) => b.name),
    animations: data.animations.map((a) => ({ name: a.name, length: a.length, loop: a.loop })),
    bounds: { min: [-max[0] / 16, min[1] / 16, -max[2] / 16], max: [-min[0] / 16, max[1] / 16, -min[2] / 16] },
    setPose,
  };
}
