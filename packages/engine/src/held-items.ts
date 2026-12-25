// 手里拿的物品（游戏的 ItemInHandLayer、ItemTransform）：EntityOptions.items、PlayerOptions.items。
// 物品用和 ctx.resources.item() 同一套的模型（平面物品带侧壁、方块物品、盾牌旗帜头颅这些实体渲染的物品），
// 放法：模型的 translateToHand（挂在手臂部件上），再 X −90°、Y 180°、平移 (±1, 2, −10)/16 格，再乘物品模型的第三人称 display。
// 数值按游戏 26.1.2 本机核对（反编译只在仓库外的 scratch 里看）。
import { normalizeResourceId, type ItemDisplay } from '@allay/assets';
import { HeadItemSchema, HeldItemsSchema, type HeldItem, type HeldItems, type PlayerArmor } from '@allay/template-sdk';
import type { HeadTransforms } from './entity-models';
import * as THREE from 'three';

/** ItemTransform.apply：translate(t / 16) · rotate(XYZ) · scale */
export function displayMatrix(d: ItemDisplay): THREE.Matrix4 {
  const D = Math.PI / 180;
  const r = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(d.rotation[0] * D, d.rotation[1] * D, d.rotation[2] * D, 'XYZ'));
  return new THREE.Matrix4()
    .makeTranslation(d.translation[0] / 16, d.translation[1] / 16, d.translation[2] / 16)
    .multiply(r)
    .multiply(new THREE.Matrix4().makeScale(d.scale[0], d.scale[1], d.scale[2]));
}

export type Hand = 'right' | 'left';
/** 拿在哪：两只手（第三人称的 display），或嘴里、爪子里（ground 的 display，狐狸、海豚、熊猫），或展示框里（fixed，再缩一半） */
export type HeldPlace = Hand | 'ground' | 'fixed';
/** 按一件物品建好挂上去的对象（部件坐标，像素）；物品不在时 null */
export type HeldItemSource = (item: HeldItem, at: HeldPlace) => Promise<THREE.Object3D | null>;

/** 检查模板给的 items（不合格抛 TypeError）；没写为 undefined */
export function checkHeldItems(items: unknown): HeldItems | undefined {
  if (items === undefined) return undefined;
  const r = HeldItemsSchema.safeParse(items);
  if (!r.success) throw new TypeError(`invalid items: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return r.data;
}

/** 戴在头上的一件物品建好的对象（头部件坐标，像素）；物品不在时 null */
export type HeadItemSource = (item: HeldItem, t: HeadTransforms) => Promise<THREE.Object3D | null>;

/**
 * armor.head 是 { item } 时拆出来（其余的照盔甲画）；{ item } 写得不对抛 TypeError。
 * 返回的 armor 去掉了 head 的物品（没有别的槽位时为 undefined）
 */
export function splitHeadItem(armor: PlayerArmor | undefined): { armor: PlayerArmor | undefined; headItem: HeldItem | undefined } {
  const head: unknown = armor?.head;
  if (!armor || typeof head !== 'object' || head === null || !('item' in head)) return { armor, headItem: undefined };
  const r = HeadItemSchema.safeParse(head);
  if (!r.success) throw new TypeError(`invalid armor.head item: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  const rest: PlayerArmor = { ...armor };
  delete rest.head;
  return { armor: Object.values(rest).some((v) => v) ? rest : undefined, headItem: r.data.item };
}

/** 原版 item/generated 的 display.head（26.1.2）：读不到物品模型的平面物品用；方块物品的 block/block 没写 head */
export const HEAD_DISPLAY_DEFAULT: ItemDisplay = { rotation: [0, 180, 0], translation: [0, 13, 7], scale: [1, 1, 1] };

/** CustomHeadLayer.translateToHead（头部件坐标，像素）：往上 0.25 格再挪 yOffset，绕 y 转半圈，缩放 (0.625, −0.625, −0.625) 格 */
export function headItemMatrix(t: HeadTransforms): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeTranslation(0, (-0.25 + t.yOffset) * 16, 0)
    .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
    .multiply(new THREE.Matrix4().makeScale(0.625 * 16, -0.625 * 16, -0.625 * 16));
}

/** 物品的 ID（补上命名空间） */
export function heldItemId(item: HeldItem): string {
  const id = typeof item === 'string' ? item : item.id;
  return normalizeResourceId(id) ?? id;
}

/** 两只手：[手, 物品]，没拿东西的不列 */
export function heldPairs(items: HeldItems | undefined): [Hand, HeldItem][] {
  const out: [Hand, HeldItem][] = [];
  if (items?.mainHand) out.push(['right', items.mainHand]);
  if (items?.offHand) out.push(['left', items.offHand]);
  return out;
}

/** 原版 item/generated（平面物品）和 block/block（方块物品）的 thirdperson_righthand（26.1.2）：读不到物品模型时用 */
export const THIRD_PERSON_DEFAULT: Readonly<Record<'item' | 'block', ItemDisplay>> = {
  item: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] },
  block: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.375, 0.375, 0.375] },
};
/** 物品模型没写时：不变换（游戏的 ItemTransform.NO_TRANSFORM） */
export const NO_TRANSFORM: ItemDisplay = { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] };

/** ItemTransform.apply 的左手：平移的 x、转角的 y 和 z 取反 */
export function handDisplayMatrix(d: ItemDisplay, hand: Hand): THREE.Matrix4 {
  if (hand === 'right') return displayMatrix(d);
  return displayMatrix({ rotation: [d.rotation[0], -d.rotation[1], -d.rotation[2]], translation: [-d.translation[0], d.translation[1], d.translation[2]], scale: d.scale });
}

/** ItemInHandLayer：部件坐标是像素，先放大 16 倍换成格，再 X −90°、Y 180°、平移 (±1, 2, −10)/16（左手 x 取反） */
export function handMatrix(hand: Hand): THREE.Matrix4 {
  const s = hand === 'left' ? -1 : 1;
  return new THREE.Matrix4()
    .makeScale(16, 16, 16)
    .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
    .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
    .multiply(new THREE.Matrix4().makeTranslation(s / 16, 2 / 16, -10 / 16));
}

/**
 * 挂在手臂下的一只手：枢轴临时挪过的（骷髅、细手臂的玩家）要按手臂当前的转动换算到手臂的坐标里——
 * 游戏是 平移(枢轴 + shift)·转动，挂在手臂下等于 平移(枢轴)·转动·平移(转动⁻¹·shift)
 */
export interface HandSlot {
  hand: Hand;
  group: THREE.Group;
  arm: THREE.Object3D;
  shift: THREE.Vector3;
}
export function syncHandSlots(slots: readonly HandSlot[], visible = true): void {
  const q = new THREE.Quaternion();
  for (const s of slots) {
    s.group.visible = visible;
    s.group.position.copy(s.shift).applyQuaternion(q.copy(s.arm.quaternion).invert());
  }
}

/** 把手里的东西挂到手臂上（每只手一个 hand:right / hand:left 的 Group），返回挂上的 */
export async function attachHeldItems(
  items: HeldItems | undefined,
  arms: Readonly<Record<Hand, { arm: THREE.Object3D; shift?: readonly [number, number, number] } | undefined>>,
  held: HeldItemSource,
): Promise<HandSlot[]> {
  const slots: HandSlot[] = [];
  for (const [hand, item] of heldPairs(items)) {
    const a = arms[hand];
    if (!a) continue;
    const object = await held(item, hand);
    if (!object) continue;
    const group = new THREE.Group();
    group.name = `hand:${hand}`;
    group.add(object);
    a.arm.add(group);
    slots.push({ hand, group, arm: a.arm, shift: new THREE.Vector3(...(a.shift ?? [0, 0, 0])) });
  }
  syncHandSlots(slots);
  return slots;
}
