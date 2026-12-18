// 背包里的人穿着盔甲栏里的东西（主控 2026-12-09）：盔甲物品换成玩家的盔甲层，头上戴的方块（雕刻过的南瓜）按游戏的
// “头上的物品”画法放在头上，头颅按游戏的“戴着的头颅”画法放。规则按游戏 26.1.2 本机核对，只取数值：
// - 盔甲物品：<材质>_helmet / _chestplate / _leggings / _boots，金的物品叫 golden_，海龟壳头盔叫 turtle_helmet；
// - 头上的方块：先到头部件的枢轴，往上 0.25 格（4 像素），绕 y 转半圈，缩放 (0.625, −0.625, −0.625)，方块中心在那里。
//   方块的 display 没写 head，所以就是边长 0.625 格（10 像素）的方块，正面（北面）朝着人脸的方向；
// - 头颅：在头部件的坐标里（像素、y 朝下、正面朝 −z）直接放头颅模型，放大 1.1875 倍（头颅的模型空间和头部件一样朝向）。
import type { ArmorMaterial, PlayerArmor } from '@allay/template-sdk';
import * as THREE from 'three';
import { createBlockItem } from './blocks';
import { createEntityModel } from './entity';
import { SKULL_MODELS } from './entity-models';
import type { EngineResources, Warn } from './resources';

export type WornSlot = 'head' | 'chest' | 'legs' | 'feet';
export type Worn = Partial<Record<WornSlot, string | null>>;

const PIECE: Record<WornSlot, string> = { head: 'helmet', chest: 'chestplate', legs: 'leggings', feet: 'boots' };
const MATERIAL: Record<string, ArmorMaterial> = {
  leather: 'leather',
  chainmail: 'chainmail',
  iron: 'iron',
  golden: 'gold',
  diamond: 'diamond',
  netherite: 'netherite',
  copper: 'copper',
};
/** 能戴在头上、按方块画的东西（游戏里可装备在头上的方块物品，头颅除外） */
const HEAD_BLOCKS: ReadonlySet<string> = new Set(['minecraft:carved_pumpkin']);

/** 盔甲栏里的物品 ID → 玩家的盔甲和头上戴的方块；放错槽的、不认识的不穿 */
export function wornToArmor(worn: Worn): { armor: PlayerArmor; headBlock: string | null; headSkull: string | null } {
  const armor: PlayerArmor = {};
  let headBlock: string | null = null;
  let headSkull: string | null = null;
  for (const slot of Object.keys(PIECE) as WornSlot[]) {
    const id = worn[slot];
    if (!id) continue;
    const name = id.startsWith('minecraft:') ? id.slice('minecraft:'.length) : id;
    if (slot === 'head' && name === 'turtle_helmet') armor.head = 'turtle_scute';
    else if (slot === 'chest' && name === 'elytra') armor.chest = 'elytra';
    else if (slot === 'head' && HEAD_BLOCKS.has(`minecraft:${name}`)) headBlock = `minecraft:${name}`;
    else if (slot === 'head' && `minecraft:${name}` in SKULL_MODELS) headSkull = `minecraft:${name}`;
    else {
      const m = new RegExp(`^([a-z]+)_${PIECE[slot]}$`).exec(name);
      const material = m ? MATERIAL[m[1]!] : undefined;
      if (material) armor[slot] = material;
    }
  }
  return { armor, headBlock, headSkull };
}

/** 头上戴的方块挂在头部件下（部件坐标是像素、y 朝下），返回释放用的函数 */
export async function attachHeadBlock(resources: EngineResources, head: THREE.Group, id: string, warn: Warn): Promise<() => void> {
  const block = await createBlockItem(resources, id, warn);
  const mesh = block.model() as THREE.Mesh;
  // 方块的坐标是格、y 朝上；转半圈再乘 (0.625, −0.625, −0.625) 合起来是 (−0.625, −0.625, 0.625)，换成像素再乘 16
  mesh.scale.set(-10, -10, 10);
  mesh.position.set(0, -4, 0);
  mesh.name = 'worn:head';
  // 界面里的人整个是镜像过的（y 朝下的正交相机），方块的材质只画正面会把朝镜头的面剔掉
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.side = THREE.DoubleSide;
  head.add(mesh);
  return () => {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
  };
}

/** 头上戴的头颅挂在头部件下（光在外面的坐标系里，同盔甲层），返回释放用的函数；贴图取不到时什么也不挂 */
export async function attachHeadSkull(
  resources: EngineResources,
  head: THREE.Group,
  id: string,
  lights: readonly [readonly [number, number, number], readonly [number, number, number]],
  warn: Warn,
): Promise<() => void> {
  const def = SKULL_MODELS[id];
  const texture = def ? await resources.texture(def.variants.default!, warn, true) : null;
  if (!def || !texture) return () => undefined;
  const model = createEntityModel(def, texture, { matrix: new THREE.Matrix4().makeScale(1.1875, 1.1875, 1.1875), lights });
  model.object.name = 'worn:skull';
  head.add(model.object);
  return () => {
    model.object.removeFromParent();
    model.dispose();
  };
}
