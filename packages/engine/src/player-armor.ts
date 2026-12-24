// 玩家的盔甲层（F3 的扩展，主控 2026-12-09 为 C175 要的）：头盔、胸甲、护腿、靴子，按原版盔甲贴图（64 × 32）的人形布局，
// 贴图运行时从资源栈取（entity/equipment/humanoid/<材质>，护腿用 humanoid_leggings/<材质>）。数值按公开的盔甲贴图布局写，用游戏 26.1.2 本机核对：
// - 头盔：头 (−4, −8, −4) 8×8×8 贴图 (0, 0) 外扩 1，加帽子层 (32, 0) 外扩 1.5；
// - 胸甲：身体 (−4, 0, −2) 8×12×4 (16, 16)、两臂 4×12×4 (40, 16)（左臂镜像），都外扩 1；细手臂的人也用 4 宽的盔甲；
// - 护腿：身体 (16, 16) 外扩 0.5，两腿 (−2, 0, −2) 4×12×4 (0, 16) 外扩 0.4（左腿镜像）；
// - 靴子：两腿外扩 0.9。
// 皮革：底层贴图乘上染色（默认 #A06540），再叠一层不染色的 leather_overlay。
// 鞘翅（胸部，代替胸甲；ElytraModel、WingsLayer）：贴图 entity/equipment/wings/elytra（64 × 32），两只翅膀 (−10, 0, 0) / (0, 0, 0) 10×20×2
// 贴图 (22, 0) 外扩 1（右翅镜像），枢轴 (±5, 0, 0)，整体往背后挪 0.125 格（模型空间 2 像素），不跟身体转；张开程度见 elytraWings。
import type { ArmorMaterial, PlayerArmor, PlayerPartName } from '@allay/template-sdk';
import * as THREE from 'three';
import { markPaintable } from './paint';
import { boxesGeometry, type ModelBox } from './box-model';
import { addGlint, loadGlintTexture, type GlintClock } from './glint';
import { setGloss } from './lighting';
import type { MobArmorKind } from './entity-models';
import { createEntityMaterial, LEVEL_LIGHTS, setEntityLights } from './player-model';

export type ArmorSlot = 'head' | 'chest' | 'legs' | 'feet';
export const ARMOR_MATERIALS: readonly ArmorMaterial[] = ['leather', 'chainmail', 'iron', 'gold', 'diamond', 'netherite', 'copper', 'turtle_scute', 'elytra'];
/** 鞘翅的贴图 */
export const ELYTRA_TEXTURE = 'minecraft:entity/equipment/wings/elytra';
const WING: ModelBox = { uv: [22, 0], from: [-10, 0, 0], size: [10, 20, 2], grow: 1 };
const WING_RIGHT: ModelBox = { uv: [22, 0], from: [0, 0, 0], size: [10, 20, 2], grow: 1, mirror: true };

/**
 * 左翅的转动（弧度，ZYX）：收拢（站着）x 15°、z −15°，平飞完全张开 x 20°、z −90°，中间按 spread 线性插值（ElytraAnimationState）；
 * 右翅 y、z 取反
 */
export function elytraWings(spread: number): { left: [number, number, number]; right: [number, number, number] } {
  const s = Number.isFinite(spread) ? Math.min(1, Math.max(0, spread)) : 0;
  const x = Math.PI / 12 + (Math.PI / 9 - Math.PI / 12) * s;
  const z = -Math.PI / 12 + (-Math.PI / 2 + Math.PI / 12) * s;
  return { left: [x, 0, z], right: [x, 0, -z] };
}

/** 蹲下时的翅膀（ElytraAnimationState）：左翅 x 40°、y 5°（0.08726646 弧度）、z −45°，右翅 y、z 取反；两只都往下 3 像素（ElytraModel） */
export function elytraCrouchWings(): { left: [number, number, number]; right: [number, number, number]; y: number } {
  const x = (Math.PI * 2) / 9;
  const y = 0.08726646;
  const z = -Math.PI / 4;
  return { left: [x, y, z], right: [x, -y, -z], y: 3 };
}

/** 玩家模型上的鞘翅（attachArmor 挂的）按张开程度（蹲下时按蹲下的样子）摆好；没有鞘翅时什么都不做 */
export function poseElytra(parts: { readonly body: THREE.Group }, spread: number, crouch = false): void {
  const root = parts.body.parent?.getObjectByName('elytra');
  if (!root) return;
  const r = crouch ? elytraCrouchWings() : { ...elytraWings(spread), y: 0 };
  const left = root.getObjectByName('elytra:left');
  const right = root.getObjectByName('elytra:right');
  left?.rotation.set(...r.left, 'ZYX');
  right?.rotation.set(...r.right, 'ZYX');
  left?.position.setY(r.y);
  right?.position.setY(r.y);
}
/** 皮革盔甲没染色时的颜色 */
export const LEATHER_DEFAULT = '#A06540';
/** 场景开了高光时各种材质反光多少（自己定的，游戏里没有） */
const ARMOR_GLOSS: Readonly<Record<ArmorMaterial, number>> = { leather: 0.12, chainmail: 0.7, iron: 1, gold: 1, diamond: 0.9, netherite: 0.9, copper: 0.9, turtle_scute: 0.35, elytra: 0.15 };

const head: ModelBox = { uv: [0, 0], from: [-4, -8, -4], size: [8, 8, 8] };
const hat: ModelBox = { uv: [32, 0], from: [-4, -8, -4], size: [8, 8, 8] };
const body: ModelBox = { uv: [16, 16], from: [-4, 0, -2], size: [8, 12, 4] };
const rightArm: ModelBox = { uv: [40, 16], from: [-3, -2, -2], size: [4, 12, 4] };
const leftArm: ModelBox = { uv: [40, 16], from: [-1, -2, -2], size: [4, 12, 4], mirror: true };
const rightLeg: ModelBox = { uv: [0, 16], from: [-2, 0, -2], size: [4, 12, 4] };
const leftLeg: ModelBox = { uv: [0, 16], from: [-2, 0, -2], size: [4, 12, 4], mirror: true };
const grow = (b: ModelBox, g: number): ModelBox => ({ ...b, grow: g });

/** 每个槽位挂在玩家哪些部件上、用哪些长方体（部件自己的坐标里，枢轴和玩家的一样） */
export function armorBoxes(slot: ArmorSlot): Partial<Record<PlayerPartName, ModelBox[]>> {
  switch (slot) {
    case 'head':
      return { head: [grow(head, 1), grow(hat, 1.5)] };
    case 'chest':
      return { body: [grow(body, 1)], rightArm: [grow(rightArm, 1)], leftArm: [grow(leftArm, 1)] };
    case 'legs':
      return { body: [grow(body, 0.5)], rightLeg: [grow(rightLeg, 0.4)], leftLeg: [grow(leftLeg, 0.4)] };
    case 'feet':
      return { rightLeg: [grow(rightLeg, 0.9)], leftLeg: [grow(leftLeg, 0.9)] };
  }
}

/**
 * 人形怪的盔甲网格（部件名是怪的部件名），按渲染器用的那一套（LayerDefinitions 的 *_ARMOR）：
 * - humanoid（HumanoidModel.createArmorMeshSet：僵尸、尸壳、溺尸、巨人、骷髅一家）：同玩家的盔甲，外层外扩 1、内层 0.5，腿再减 0.1；
 * - piglin（PiglinModel.createArmorMeshSet：猪灵、猪灵蛮兵、僵尸猪灵）：同上，外层外扩 1.02（没有耳朵）；
 * - zombie_villager（ZombieVillagerModel.createArmorLayerSet）：头盔的头低 2 像素（从 y −10 起），帽子层照旧；身体、腿再加 0.1。
 * 尸壳、巨人、凋灵骷髅的盔甲跟着整个模型一起放大，同游戏
 */
export function mobArmorBoxes(kind: MobArmorKind, slot: ArmorSlot): Record<string, ModelBox[]> {
  const outer = kind === 'piglin' ? 1.02 : 1;
  const g = slot === 'legs' ? 0.5 : outer;
  const trunk = kind === 'zombie_villager' ? 0.1 : 0;
  const leg = kind === 'zombie_villager' ? 0.1 : -0.1;
  switch (slot) {
    case 'head':
      return { head: [kind === 'zombie_villager' ? { ...head, from: [-4, -10, -4], grow: g } : grow(head, g), grow(hat, g + 0.5)] };
    case 'chest':
      return { body: [grow(body, g + trunk)], right_arm: [grow(rightArm, g)], left_arm: [grow(leftArm, g)] };
    case 'legs':
      return { body: [grow(body, g + trunk)], right_leg: [grow(rightLeg, g + leg)], left_leg: [grow(leftLeg, g + leg)] };
    case 'feet':
      return { right_leg: [grow(rightLeg, g + leg)], left_leg: [grow(leftLeg, g + leg)] };
  }
}

export function armorTexture(slot: ArmorSlot, material: ArmorMaterial, overlay = false): string {
  return `minecraft:entity/equipment/${slot === 'legs' ? 'humanoid_leggings' : 'humanoid'}/${material}${overlay ? '_overlay' : ''}`;
}

/** 槽位的写法：材质名或 { material, color } */
export function normalizePiece(p: PlayerArmor[ArmorSlot] | ArmorMaterial | undefined | null): { material: ArmorMaterial; color: string; enchanted: boolean } | null {
  // 头上戴的物品（{ item }）不是盔甲：调用方先用 splitHeadItem 拆出去
  if (!p || (typeof p === 'object' && 'item' in p)) return null;
  const v = typeof p === 'string' ? { material: p } : p;
  if (!ARMOR_MATERIALS.includes(v.material)) return null;
  const color = v.material === 'leather' && typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : LEATHER_DEFAULT;
  return { material: v.material, color, enchanted: typeof v === 'object' && 'enchanted' in v && v.enchanted === true };
}

/** #RRGGBB → sRGB 分量（0–1），着色器在 sRGB 里乘 */
export function srgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

type TextureSource = { texture(id: string, warn: (m: string) => void, optional: boolean, filter?: 'nearest' | 'linear'): Promise<THREE.Texture | null>; glintOffset?: GlintClock['glintOffset'] };
type Parts = Record<PlayerPartName, THREE.Group>;
/** 挂盔甲的部件：按名字找，至少有身体（鞘翅挂在身体的父节点上） */
type ArmorParts = { readonly body: THREE.Group } & Readonly<Partial<Record<string, THREE.Group>>>;

/**
 * 把盔甲挂到玩家模型的部件上（跟着姿势动）。海龟壳只有头盔；没有的贴图（没有原版素材、材质不认识）记一条警告、跳过这一件。
 * 返回释放用的函数。boxesOf 给每个槽位挂在哪些部件上（不写是玩家的 armorBoxes；人形怪用 mobArmorBoxes）
 */
export async function attachArmor(
  resources: TextureSource,
  parts: ArmorParts,
  armor: PlayerArmor,
  warn: (m: string) => void,
  boxesOf: (slot: ArmorSlot) => Readonly<Partial<Record<string, readonly ModelBox[]>>> = armorBoxes,
): Promise<() => void> {
  const owned: { dispose(): void }[] = [];
  const slots: ArmorSlot[] = ['feet', 'legs', 'chest', 'head'];
  for (const slot of slots) {
    const piece = normalizePiece(armor[slot]);
    if (!piece) {
      if (armor[slot]) warn(`unknown armor material for ${slot}`);
      continue;
    }
    if (piece.material === 'turtle_scute' && slot !== 'head') {
      warn('turtle_scute armor only has a helmet');
      continue;
    }
    if (piece.material === 'elytra') {
      if (slot !== 'chest') warn('elytra can only be worn on the chest');
      else owned.push({ dispose: await attachElytra(resources, parts, piece.enchanted, warn) });
      continue;
    }
    const layers: { id: string; tint: [number, number, number] | null }[] = [{ id: armorTexture(slot, piece.material), tint: piece.material === 'leather' ? srgb(piece.color) : null }];
    if (piece.material === 'leather') layers.push({ id: armorTexture(slot, 'leather', true), tint: null });
    let order = 1;
    for (const layer of layers) {
      const tex = await resources.texture(layer.id, warn, true);
      if (!tex) {
        warn(`armor texture missing: ${layer.id}`);
        break;
      }
      const material = createEntityMaterial(tex);
      markPaintable(material, layer.id);
      setEntityLights(material, LEVEL_LIGHTS[0], LEVEL_LIGHTS[1]);
      setGloss(material, piece.enchanted ? 1 : ARMOR_GLOSS[piece.material]);
      if (layer.tint) (material.uniforms.tint!.value as THREE.Vector3).set(...layer.tint);
      owned.push(material);
      for (const [name, boxes] of Object.entries(boxesOf(slot))) {
        const part = parts[name];
        const geom = part && boxes ? boxesGeometry(boxes, 64, 32) : null;
        if (!part || !geom) continue;
        owned.push(geom);
        const mesh = new THREE.Mesh(geom, material);
        mesh.name = `armor:${slot}`;
        // 叠在同一几何上的第二层（皮革的花纹）后画
        mesh.renderOrder = order;
        part.add(mesh);
      }
      order++;
    }
    // 附魔的盔甲：这一件的每一层上叠光效（盔甲用 enchanted_glint_armor，缩放 0.16）
    if (piece.enchanted) {
      const glint = await loadGlintTexture(resources, 'armor', warn);
      if (glint) {
        const clock = resources.glintOffset ? { glintOffset: resources.glintOffset } : undefined;
        for (const g of Object.values(parts)) {
          if (!g) continue;
          const remove = addGlint(g, glint, 'armor', clock, (m) => m.parent === g && m.name === `armor:${slot}`);
          owned.push({ dispose: remove });
        }
      }
    }
  }
  return () => {
    for (const o of owned) o.dispose();
  };
}

/** 鞘翅挂在模型的根上（和部件同级，不跟身体转），收拢的样子；返回释放用的函数 */
async function attachElytra(resources: TextureSource, parts: ArmorParts, enchanted: boolean, warn: (m: string) => void): Promise<() => void> {
  const model = parts.body.parent;
  const tex = model ? await resources.texture(ELYTRA_TEXTURE, warn, true) : null;
  if (!model || !tex) {
    warn(`armor texture missing: ${ELYTRA_TEXTURE}`);
    return () => undefined;
  }
  const owned: { dispose(): void }[] = [];
  const material = createEntityMaterial(tex);
  markPaintable(material, ELYTRA_TEXTURE);
  setEntityLights(material, LEVEL_LIGHTS[0], LEVEL_LIGHTS[1]);
  owned.push(material);
  const root = new THREE.Group();
  root.name = 'elytra';
  root.position.set(0, 0, 2);
  for (const [name, box, x] of [['elytra:left', WING, 5], ['elytra:right', WING_RIGHT, -5]] as const) {
    const geom = boxesGeometry([box], 64, 32);
    if (!geom) continue;
    owned.push(geom);
    const wing = new THREE.Group();
    wing.name = name;
    wing.position.set(x, 0, 0);
    const mesh = new THREE.Mesh(geom, material);
    mesh.name = 'armor:elytra';
    wing.add(mesh);
    root.add(wing);
  }
  model.add(root);
  poseElytra(parts, 0);
  if (enchanted) {
    const glint = await loadGlintTexture(resources, 'armor', warn);
    if (glint) {
      const clock = resources.glintOffset ? { glintOffset: resources.glintOffset } : undefined;
      for (const wing of root.children) owned.push({ dispose: addGlint(wing as THREE.Group, glint, 'armor', clock, (m) => m.name === 'armor:elytra') });
    }
  }
  return () => {
    model.remove(root);
    for (const o of owned) o.dispose();
  };
}

/** 盔甲层的光：和玩家本身一样可以换（界面里的人用界面的光） */
export function setArmorLights(parts: Parts, l0: readonly [number, number, number], l1: readonly [number, number, number]): void {
  const groups: THREE.Object3D[] = [...Object.values(parts), ...((parts.body.parent?.getObjectByName('elytra')?.children ?? []) as THREE.Object3D[])];
  for (const g of groups)
    for (const c of g.children)
      if (c instanceof THREE.Mesh && c.name.startsWith('armor:')) setEntityLights(c.material as THREE.ShaderMaterial, l0, l1);
}
