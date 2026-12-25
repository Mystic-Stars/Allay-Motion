// 拿在手里的一件物品的对象（held-items.ts 的放法 + ctx.resources.item() 的模型）：单独一个文件，免得 entity.ts 和 items.ts 互相引用
import type { HeldItem } from '@allay/template-sdk';
import * as THREE from 'three';
import { PLACED_DISPLAY_DEFAULT } from './block-entity-items';
import { createEntityModel } from './entity';
import { SKULL_MODELS, type HeadTransforms } from './entity-models';
import { displayMatrix, handDisplayMatrix, handMatrix, HEAD_DISPLAY_DEFAULT, headItemMatrix, heldItemId, NO_TRANSFORM, THIRD_PERSON_DEFAULT, type HeldPlace } from './held-items';
import { createItemHandle } from './items';
import type { EngineResources, Warn } from './resources';

/**
 * 一件拿在手里的物品：挂在手臂部件下（部件坐标），物品的 display 按资源栈里的物品模型（沿 parent 链）；嘴里、爪子里的（ground）只换成格、乘 ground 的 display；
 * 两份目录里的物品读不到模型时按原版 item/generated、block/block 的值。物品不在资源栈里：记一条警告，返回 null
 */
export async function createHeldItemObject(resources: EngineResources, item: HeldItem, at: HeldPlace, warn: Warn): Promise<THREE.Object3D | null> {
  const id = heldItemId(item);
  resources = resources.withTextures(typeof item === 'string' ? undefined : item.textures);
  const handle = await createItemHandle(resources, id, warn, true);
  if (!handle) {
    warn(`held item not found: ${id}`);
    return null;
  }
  const enchanted = typeof item === 'string' ? undefined : item.enchanted;
  const object = handle.single(enchanted === undefined ? { view: 'model' } : { view: 'model', glint: enchanted });
  const resolved = await resources.itemModel(id).catch(() => null);
  const group = new THREE.Group();
  group.name = `held:${at}`;
  group.matrixAutoUpdate = false;
  if (at === 'ground' || at === 'fixed') {
    const display = resolved ? (resolved.model[0]?.[at] ?? NO_TRANSFORM) : PLACED_DISPLAY_DEFAULT[handle.kind][at];
    const size = at === 'fixed' ? 8 : 16;
    group.matrix.makeScale(size, size, size).multiply(displayMatrix(display));
  } else {
    const display = resolved ? (resolved.model[0]?.[at === 'right' ? 'thirdpersonRight' : 'thirdpersonLeft'] ?? NO_TRANSFORM) : THIRD_PERSON_DEFAULT[handle.kind];
    group.matrix.copy(handMatrix(at).multiply(handDisplayMatrix(display, at)));
  }
  group.add(object);
  return group;
}

/**
 * 戴在头上的一件物品（CustomHeadLayer），头部件坐标（像素）：头颅按头颅模型挪 skullYOffset、放大 1.1875 倍；
 * 别的物品按 translateToHead 再乘物品模型的 display.head（读不到模型的平面物品按原版 item/generated，方块物品不变换）。
 * 水平缩放乘在最外面。物品或头颅的贴图不在：记一条警告，返回 null
 */
export async function createHeadItemObject(resources: EngineResources, item: HeldItem, t: HeadTransforms, warn: Warn): Promise<THREE.Object3D | null> {
  const id = heldItemId(item);
  resources = resources.withTextures(typeof item === 'string' ? undefined : item.textures);
  const group = new THREE.Group();
  group.scale.set(t.horizontalScale, 1, t.horizontalScale);
  const skull = SKULL_MODELS[id];
  if (skull) {
    const texture = await resources.texture(skull.variants.default!, warn, true);
    if (!texture) {
      warn(`head item texture missing: ${skull.variants.default!}`);
      return null;
    }
    const matrix = new THREE.Matrix4().makeTranslation(0, t.skullYOffset * 16, 0).multiply(new THREE.Matrix4().makeScale(1.1875, 1.1875, 1.1875));
    const model = createEntityModel(skull, texture, { matrix });
    group.name = 'head:skull';
    group.add(model.object);
    return group;
  }
  const handle = await createItemHandle(resources, id, warn, true);
  if (!handle) {
    warn(`head item not found: ${id}`);
    return null;
  }
  const enchanted = typeof item === 'string' ? undefined : item.enchanted;
  const object = handle.single(enchanted === undefined ? { view: 'model' } : { view: 'model', glint: enchanted });
  const resolved = await resources.itemModel(id).catch(() => null);
  const display = resolved ? (resolved.model[0]?.head ?? NO_TRANSFORM) : handle.kind === 'item' ? HEAD_DISPLAY_DEFAULT : NO_TRANSFORM;
  const placed = new THREE.Group();
  placed.matrixAutoUpdate = false;
  placed.matrix.copy(headItemMatrix(t).multiply(displayMatrix(display)));
  placed.add(object);
  group.name = 'head:item';
  group.add(placed);
  return group;
}
