// .bbmodel 归一后的面 → 几何（docs/model-editor.md）。单独一个文件：model-object.ts 建模型用，paint.ts 编辑形状时重做几何也用
import { rotateZyx, type ModelData } from '@allay/assets';
import * as THREE from 'three';

type Triple = [number, number, number];
/** part：每个顶点属于第几个元素（ModelData.parts 的序号） */
export type Faces = { pos: number[]; nor: number[]; uv: number[]; idx: number[]; part?: number[] };

/** 骨骼 → 贴图 → 合好的面；元素自己的平移、旋转、缩放直接算进顶点 */
export function gather(data: ModelData): Map<number, Map<number, Faces>> {
  const bones = new Map<number, Map<number, Faces>>();
  for (const [part, p] of data.parts.entries()) {
    let sets = bones.get(p.bone);
    if (!sets) bones.set(p.bone, (sets = new Map()));
    for (const f of p.faces) {
      let g = sets.get(f.texture);
      if (!g) sets.set(f.texture, (g = { pos: [], nor: [], uv: [], idx: [], part: [] }));
      const base = g.pos.length / 3;
      f.points.forEach((q, i) => {
        const at = rotateZyx(q.map((v, k) => v * p.scale[k]!) as Triple, p.rotation);
        g.pos.push(at[0] + p.origin[0], at[1] + p.origin[1], at[2] + p.origin[2]);
        const n = rotateZyx(f.normals[i]!.map((v, k) => v / (p.scale[k] || 1)) as Triple, p.rotation);
        const len = Math.hypot(...n) || 1;
        g.nor.push(n[0] / len, n[1] / len, n[2] / len);
        // 引擎的贴图第一行在 v = 1（数据在 CPU 上翻过）
        g.uv.push(f.uv[i]![0], 1 - f.uv[i]![1]);
        g.part!.push(part);
      });
      for (let i = 1; i + 1 < f.points.length; i++) g.idx.push(base, base + i, base + i + 1);
    }
  }
  return bones;
}

/** 编辑中的形状（只有一张贴图）：骨骼按静止的姿势直接算进顶点，合成一份 */
export function restFaces(data: ModelData): Faces {
  const out: Faces = { pos: [], nor: [], uv: [], idx: [] };
  for (const [bone, sets] of gather(data)) {
    const f = sets.get(0);
    if (!f) continue;
    const base = out.pos.length / 3;
    for (let i = 0; i < f.pos.length; i += 3) {
      let at = f.pos.slice(i, i + 3) as Triple;
      let n = f.nor.slice(i, i + 3) as Triple;
      for (let b = bone; b >= 0; b = data.bones[b]!.parent) {
        const { origin, rotation } = data.bones[b]!;
        at = rotateZyx(at, rotation).map((v, k) => v + origin[k]!) as Triple;
        n = rotateZyx(n, rotation);
      }
      out.pos.push(...at);
      out.nor.push(...n);
    }
    out.uv.push(...f.uv);
    for (const i of f.idx) out.idx.push(base + i);
  }
  return out;
}

export function facesGeometry(f: Faces): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(f.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(f.uv, 2));
  g.setIndex(f.idx);
  // 碎裂按它分盒子（docs/animation-editor.md 14.2）
  if (f.part) g.userData.part = Uint32Array.from(f.part);
  return g;
}

/** 模型的第几张贴图，在能画的材质上的记号（paint.ts） */
export const modelTextureId = (index: number): string => `model-texture:${index}`;
