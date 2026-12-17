// 结构里方块实体上摆的物品（游戏的 CampfireRenderer、VaultRenderer）：营火四个格子上烤的东西、宝库里展示的物品。
// 物品用和 ctx.resources.item() 同一套的模型（平面物品带侧壁、方块物品、实体渲染的物品），摊成方块内坐标的面，挂在那一格的烘焙结果后面。
// 物品模型的 display（fixed、ground）按资源栈里的物品模型（沿 parent 链）；两份目录里的物品（没有物品模型可读）按原版 item/generated 和 block/block 的值。
import type { BakedBlock, BakedQuad, BlockEntityData, Face, ItemDisplay } from '@allay/assets';
import { normalizeResourceId, parseBlockState } from '@allay/assets';
import * as THREE from 'three';
import { bakedBlockQuads, transformQuads } from './block-object';
import { spawnerMob } from './block-entities';
import { poseOpsMatrix } from './entity';
import type { ModelPart } from './box-model';
import { displayMatrix } from './held-items';
import { createItemHandle } from './items';
import { textureInfo, type EngineResources } from './resources';

/** 营火、宝库的数据 */
export type ItemHolderData = Extract<BlockEntityData, { kind: 'campfire' | 'vault' }>;

/** 原版 item/generated（平面物品）和 block/block（方块物品）的 display.fixed、display.ground（26.1.2）：读不到物品模型时用 */
const DISPLAY: Readonly<Record<'item' | 'block', Readonly<Record<'fixed' | 'ground', ItemDisplay>>>> = {
  item: { fixed: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] }, ground: { rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] } },
  block: { fixed: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [0.5, 0.5, 0.5] }, ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.25, 0.25, 0.25] } },
};
export { DISPLAY as PLACED_DISPLAY_DEFAULT };
/** 物品模型没写这一项时：不变换（游戏的 ItemTransform.NO_TRANSFORM） */
const IDENTITY: ItemDisplay = { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] };

const D = Math.PI / 180;
const M = () => new THREE.Matrix4();
const T = (x: number, y: number, z: number) => M().makeTranslation(x, y, z);
const mul = (...ms: THREE.Matrix4[]) => ms.reduce((a, b) => a.multiply(b), M());

export { displayMatrix };

/** 游戏的 Direction.get2DDataValue / toYRot：南 0、西 1、北 2、东 3 */
const DIR_2D = ['south', 'west', 'north', 'east'] as const;

/** 这一格要摆的物品：物品 ID、方块内的变换（乘在物品模型的 display 前面）、用哪种 display */
export function itemPlacements(state: string, data: ItemHolderData): { id: string; matrix: THREE.Matrix4; context: 'fixed' | 'ground' }[] {
  const parsed = parseBlockState(state);
  if (!parsed) return [];
  const name = parsed.name.replace(/^minecraft:/, '');
  // 营火（CampfireRenderer）：第 i 格朝 Direction.from2DDataValue((i + facing.2D) % 4)，
  // translate(0.5, 0.44921875, 0.5) · rotate(Y, −dir.toYRot) · rotate(X, 90°) · translate(−0.3125, −0.3125, 0) · scale(0.375)，物品按 fixed
  if (data.kind === 'campfire' && (name === 'campfire' || name === 'soul_campfire')) {
    const facing = Math.max(0, DIR_2D.indexOf((parsed.props.facing ?? 'north') as (typeof DIR_2D)[number]));
    return data.items.slice(0, 4).flatMap((item, slot) => {
      if (!item) return [];
      const dir = (slot + facing) % 4;
      const matrix = mul(T(0.5, 0.44921875, 0.5), M().makeRotationY(-dir * 90 * D), M().makeRotationX(90 * D), T(-0.3125, -0.3125, 0), M().makeScale(0.375, 0.375, 0.375));
      return [{ id: item.id, matrix, context: 'fixed' as const }];
    });
  }
  // 宝库（VaultRenderer）：有展示物品时 translate(0.5, 0.4, 0.5) · rotate(Y, spin)，物品按 ground。静止的样子：spin 0、只画一件
  // （游戏按数量叠几件、偏移用物品的数字 ID 做种子的随机数，这里拿不到）
  if (data.kind === 'vault' && name === 'vault' && data.displayItem) return [{ id: data.displayItem.id, matrix: T(0.5, 0.4, 0.5), context: 'ground' }];
  return [];
}

function dirOf(n: THREE.Vector3): Face {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return n.y >= 0 ? 'up' : 'down';
  if (ax >= az) return n.x >= 0 ? 'east' : 'west';
  return n.z >= 0 ? 'south' : 'north';
}

/** 材质上的贴图 ID（引擎贴图的 userData）；没有的（占位）返回 null */
function textureIdOf(material: THREE.Material): string | null {
  const map = material instanceof THREE.ShaderMaterial ? (material.uniforms.map?.value as THREE.Texture | undefined) : (material as THREE.MeshBasicMaterial).map;
  const info = map ? textureInfo(map) : null;
  return info && !info.missing ? info.id : null;
}

/**
 * 物品的 Three 对象摊成方块面：每个网格按 (0, 1, 2)、(0, 2, 3) 的四边形读，贴图按材质，平面物品叠层的颜色当着色；
 * 第 k 个叠层（同一件平面物品的第二层起）沿法线往外挪 k/256 格（共面，代替游戏的多边形偏移）
 */
export function objectQuads(object: THREE.Object3D, matrix: THREE.Matrix4): BakedQuad[] {
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.matrix.copy(matrix);
  root.add(object);
  root.updateMatrixWorld(true);
  const out: BakedQuad[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  let layer = 0;
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geom = o.geometry as THREE.BufferGeometry;
    const pos = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const index = geom.getIndex();
    if (!pos || !uv || !index) return;
    const materials = Array.isArray(o.material) ? (o.material as THREE.Material[]) : [o.material as THREE.Material];
    const groups = geom.groups.length > 0 ? geom.groups : [{ start: 0, count: index.count, materialIndex: 0 }];
    const flat = !Array.isArray(o.material) && o.material instanceof THREE.MeshBasicMaterial && o.material.polygonOffset;
    const push = flat ? (++layer, layer / 256) : 0;
    for (const g of groups) {
      const material = materials[g.materialIndex ?? 0];
      if (!material) continue;
      const texture = textureIdOf(material);
      if (!texture) continue;
      const c = material instanceof THREE.MeshBasicMaterial ? material.color : null;
      const tint: [number, number, number] | null = c && (c.r !== 1 || c.g !== 1 || c.b !== 1) ? (c.clone().convertLinearToSRGB().toArray() as [number, number, number]) : null;
      for (let t = g.start; t + 5 < g.start + g.count; t += 6) {
        const ids = [index.getX(t), index.getX(t + 1), index.getX(t + 2), index.getX(t + 5)];
        const corners = ids.map((i) => v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).toArray());
        const uvs = ids.flatMap((i) => [uv.getX(i), uv.getY(i)]);
        e1.fromArray(corners[1]!).sub(v.fromArray(corners[0]!));
        e2.fromArray(corners[2]!).sub(v);
        n.crossVectors(e1, e2);
        if (n.lengthSq() === 0) continue;
        n.normalize();
        if (push) for (const p of corners) for (let k = 0; k < 3; k++) p[k]! += n.getComponent(k) * push;
        out.push({ pos: corners.flat(), uv: uvs, texture, cull: null, dir: dirOf(n), tint, shade: true });
      }
    }
  });
  root.remove(object);
  return out;
}

/** 部件在初始姿势下的放法（模型像素，从根往下乘每一级的 枢轴平移 · ZYX 转动）；找不到时 null */
function partRestMatrix(parts: readonly ModelPart[], name: string): THREE.Matrix4 | null {
  for (const p of parts) {
    const local = M().makeTranslation(...p.pivot).multiply(M().makeRotationFromEuler(new THREE.Euler(...(p.rotation ?? [0, 0, 0]), 'ZYX')));
    if (p.name === name) return local;
    const below = partRestMatrix(p.children ?? [], name);
    if (below) return local.multiply(below);
  }
  return null;
}

/**
 * 刷怪笼里展示的生物挂着的方块模型（哞菇的蘑菇，EntityModelDef.blocks）：方块格里的放法；生物没有挂方块时为空。
 * 生物是初始姿势（游戏里展示的生物不 tick），挂在部件里的按部件的初始放法
 */
export function spawnerBlockPlacements(entity: string): { id: string; matrix: THREE.Matrix4 }[] {
  const mob = spawnerMob(entity);
  const blocks = mob?.def.blocks;
  const id = mob?.variant !== undefined ? blocks?.block[mob.variant] : undefined;
  if (!mob || !blocks || !id) return [];
  const parts = mob.def.variantParts?.[mob.variant ?? ''] ?? mob.def.parts;
  return blocks.at.flatMap((at) => {
    const parent = at.part ? partRestMatrix(parts, at.part) : M();
    return parent ? [{ id, matrix: mul(mob.matrix, parent, poseOpsMatrix(at.ops)) }] : [];
  });
}

/**
 * 结构里营火、宝库上的物品：带物品的格子在已有的格子（cells 里的，或烘焙结果）后面加一个部件。
 * 物品读不到（资源栈里没有）的不画；返回的 Map 只含有物品的格子
 */
export async function blockEntityItemCells(
  resources: EngineResources,
  grid: { blocks: ArrayLike<number> },
  baked: readonly (BakedBlock | null)[],
  entries: readonly { index: number; data: BlockEntityData }[] | undefined,
  cells: ReadonlyMap<number, BakedBlock>,
  warn: (m: string) => void,
): Promise<Map<number, BakedBlock>> {
  const out = new Map<number, BakedBlock>();
  const quadCache = new Map<string, Promise<BakedQuad[]>>();
  const itemQuads = (id: string, matrix: THREE.Matrix4, context: 'fixed' | 'ground'): Promise<BakedQuad[]> => {
    const key = `${id}|${context}|${matrix.elements.join(',')}`;
    let p = quadCache.get(key);
    if (!p) {
      p = createItemHandle(resources, id, warn, true).then(async (handle) => {
        if (!handle) return [];
        // 物品模型里写的 display（第一部分的，沿 parent 链）；两份目录里的物品读不到模型，用原版的值
        const resolved = await resources.itemModel(normalizeResourceId(id) ?? id).catch(() => null);
        const display = resolved ? (resolved.model[0]?.[context] ?? IDENTITY) : DISPLAY[handle.kind][context];
        const object = handle.single({ view: 'model' });
        const quads = objectQuads(object, mul(matrix, displayMatrix(display)));
        // 只借它的几何体读一遍：几何体、材质用完就放掉（贴图归资源缓存）
        object.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          (o.geometry as THREE.BufferGeometry).dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as THREE.Material).dispose();
        });
        return quads;
      });
      quadCache.set(key, p);
    }
    return p;
  };
  const blockQuads = (id: string, matrix: THREE.Matrix4): Promise<BakedQuad[]> => {
    const key = `block|${id}|${matrix.elements.join(',')}`;
    let p = quadCache.get(key);
    if (!p) {
      // 宿主烘焙好的方块状态（真的方块模型，蘑菇是交叉的两片）
      p = resources.blockModel(id).then((b) => (b ? transformQuads(bakedBlockQuads(b), matrix) : []));
      quadCache.set(key, p);
    }
    return p;
  };
  for (const { index, data } of entries ?? []) {
    // 刷怪笼里的生物挂着的方块（哞菇的蘑菇）：加在已经画了生物的格子后面
    if ((data.kind === 'spawner' || data.kind === 'trial_spawner') && data.entity) {
      const block = cells.get(index) ?? baked[grid.blocks[index] ?? 0];
      const name = block ? parseBlockState(block.state)?.name.replace(/^minecraft:/, '') : undefined;
      if (!block || name !== data.kind) continue;
      const quads = (await Promise.all(spawnerBlockPlacements(data.entity).map((p) => blockQuads(p.id, p.matrix)))).flat();
      if (quads.length > 0) out.set(index, { ...block, parts: [...block.parts, { choices: [{ weight: 1, quads }] }] });
      continue;
    }
    if (data.kind !== 'campfire' && data.kind !== 'vault') continue;
    const block = cells.get(index) ?? baked[grid.blocks[index] ?? 0];
    if (!block) continue;
    const quads = (await Promise.all(itemPlacements(block.state, data).map((p) => itemQuads(p.id, p.matrix, p.context)))).flat();
    if (quads.length > 0) out.set(index, { ...block, parts: [...block.parts, { choices: [{ weight: 1, quads }] }] });
  }
  return out;
}
