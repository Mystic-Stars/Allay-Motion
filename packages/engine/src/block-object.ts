// 挂在实体上的方块模型（哞菇的蘑菇，EntityModelDef.blocks）：宿主烘焙好的方块状态（EngineResources.blockModel），
// 在结构里摊成方块面（transformQuads），在模板的 entity() 里用和结构同一个网格器做成 Three 对象（bakedBlockObject）。
import { PLACEHOLDER_TEXTURE, type BakedBlock, type BakedQuad, type Face } from '@allay/assets';
import * as THREE from 'three';
import type { EngineResources } from './resources';
import { buildStructureObject, planStructureMesh, textureRenderClass } from './structure-mesh';

function dirOf(n: THREE.Vector3): Face {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return n.y >= 0 ? 'up' : 'down';
  if (ax >= az) return n.x >= 0 ? 'east' : 'west';
  return n.z >= 0 ? 'south' : 'north';
}

/** 方块每个部件取第一个选择（挂在实体上的方块不按位置挑变体） */
export function bakedBlockQuads(block: BakedBlock): BakedQuad[] {
  return block.parts.flatMap((p) => p.choices[0]?.quads ?? []);
}

/**
 * 方块的面（方块内 0–1）挪到中心在原点，再乘 matrix（到目标格子的方块内坐标）：面方向按变换后的法线重算，不再按相邻方块剔除；
 * matrix 翻转了手性时角的顺序倒过来，正面还朝外
 */
export function transformQuads(quads: readonly BakedQuad[], matrix: THREE.Matrix4): BakedQuad[] {
  const flip = matrix.determinant() < 0;
  const v = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  return quads.map((q) => {
    let corners = [0, 1, 2, 3].map((i) => v.set(q.pos[i * 3]! - 0.5, q.pos[i * 3 + 1]! - 0.5, q.pos[i * 3 + 2]! - 0.5).applyMatrix4(matrix).toArray());
    let uv = [...q.uv];
    if (flip) {
      corners = corners.reverse();
      uv = [3, 2, 1, 0].flatMap((i) => [q.uv[i * 2]!, q.uv[i * 2 + 1]!]);
    }
    e1.fromArray(corners[1]!).sub(v.fromArray(corners[0]!));
    e2.fromArray(corners[2]!).sub(v);
    n.crossVectors(e1, e2);
    const out: BakedQuad = { ...q, pos: corners.flat(), uv, cull: null, dir: n.lengthSq() > 0 ? dirOf(n.normalize()) : q.dir };
    return out;
  });
}

/** 方块做成 Three 对象：中心在原点、边长 1（同 ctx.resources.block().single()），面明暗、渲染类型和结构里一样 */
export async function bakedBlockObject(resources: EngineResources, block: BakedBlock, warn: (m: string) => void): Promise<THREE.Object3D | null> {
  const textures = new Map<string, THREE.Texture>();
  for (const q of bakedBlockQuads(block)) {
    if (textures.has(q.texture)) continue;
    const tex = q.texture === PLACEHOLDER_TEXTURE ? null : await resources.texture(q.texture, warn, true);
    textures.set(q.texture, tex ?? resources.placeholderTexture());
  }
  const grid = { size: [1, 1, 1] as [number, number, number], palette: ['minecraft:air', block.state], blocks: Uint16Array.from([1]) };
  const plan = planStructureMesh(grid, [null, block], { renderOf: (t) => textureRenderClass(textures.get(t) ?? resources.placeholderTexture()) });
  if (plan.groups.length === 0) return null;
  const obj = buildStructureObject(plan, textures);
  obj.object.position.set(-0.5, -0.5, -0.5);
  const g = new THREE.Group();
  g.add(obj.object);
  return g;
}
