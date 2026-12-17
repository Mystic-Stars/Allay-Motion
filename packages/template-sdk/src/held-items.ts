// 手里拿的物品（EntityOptions.items、PlayerOptions.items）的校验：引擎在 entity()、player() 里用（引擎不直接依赖 zod）
import { z } from 'zod';

/** 物品 ID：可带命名空间（不带的按 minecraft:），小写字母、数字和 _ . - /，同资源位置 */
const ITEM_ID = z.string().min(1).max(256).regex(/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/);
export const HeldItemSchema = z.union([ITEM_ID, z.strictObject({ id: ITEM_ID, enchanted: z.boolean().optional() })]);
export const HeldItemsSchema = z.strictObject({ mainHand: HeldItemSchema.optional(), offHand: HeldItemSchema.optional() });
/** armor.head 写戴在头上的物品时：{ item } */
export const HeadItemSchema = z.strictObject({ item: HeldItemSchema });
