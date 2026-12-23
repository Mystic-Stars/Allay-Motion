// 手里拿的物品（EntityOptions.items、PlayerOptions.items）的校验：引擎在 entity()、player() 里用（引擎不直接依赖 zod）
import { z } from 'zod';

/** 物品 ID：可带命名空间（不带的按 minecraft:），小写字母、数字和 _ . - /，同资源位置 */
const ITEM_ID = z.string().min(1).max(256).regex(/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/);
/** 换掉的贴图（TextureSwaps）：原来的贴图 ID → 换成的贴图 ID */
export const TextureSwapsSchema = z.record(z.string().min(1).max(256), z.string().min(1).max(256)).refine((r) => Object.keys(r).length <= 64, 'too many textures');
export const HeldItemSchema = z.union([ITEM_ID, z.strictObject({ id: ITEM_ID, enchanted: z.boolean().optional(), textures: TextureSwapsSchema.optional() })]);
export const HeldItemsSchema = z.strictObject({ mainHand: HeldItemSchema.optional(), offHand: HeldItemSchema.optional() });
/** armor.head 写戴在头上的物品时：{ item } */
export const HeadItemSchema = z.strictObject({ item: HeldItemSchema });
