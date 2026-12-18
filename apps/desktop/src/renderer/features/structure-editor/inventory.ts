// 结构编辑器第一人称的物品栏（用户 2026-12-08 要求“和 Minecraft 相同的体验”）。格子的下标照游戏的 Inventory：
// 0–8 快捷栏、9–35 背包、36–39 盔甲（脚、腿、胸、头）、40 副手；后面接生存背包的 2 × 2 合成格 41–44（游戏里合成格属于界面，关上时放回背包）。
// 规则依据：游戏 26.1.2 代码（本机核对），这里只写规则和数值。格子里放的是一叠方块（ID 和数量，数量 1 时不显示数字，和游戏一样）。
import { create } from 'zustand';
import { itemEquipSlot, itemMaxStack, stackKey, StackComponentsSchema, type StackComponents } from '@allay/assets';
import type { SkinValue } from '@allay/template-sdk';
import type { StructureInventory } from '../../../shared/structures';

/** 格子总数：背包 36 + 盔甲 4 + 副手 1 + 合成格 4 */
export const INVENTORY_SIZE = 45;
/** 快捷栏和背包（捡东西、选取方块只在这里找） */
export const MAIN_SIZE = 36;
/** 盔甲格：36 脚、37 腿、38 胸、39 头 */
export const ARMOR_START = 36;
export const OFFHAND = 40;
/** 2 × 2 合成格：41 左上、42 右上、43 左下、44 右下 */
export const CRAFT_START = 41;
export const CRAFT_SIZE = 4;

export type GameMode = 'creative' | 'survival';

/** 没选过皮肤时：粗手臂的默认皮肤 */
export const DEFAULT_SKIN: SkinValue = Object.freeze({ source: 'default', model: 'wide' });

export type ArmorKind = 'feet' | 'legs' | 'chest' | 'head';
const ARMOR_KINDS: readonly ArmorKind[] = ['feet', 'legs', 'chest', 'head'];

/** 盔甲格是哪一种（不是盔甲格为 null） */
export function armorKindOf(index: number): ArmorKind | null {
  return index >= ARMOR_START && index < ARMOR_START + 4 ? ARMOR_KINDS[index - ARMOR_START]! : null;
}

/**
 * 物品能穿在哪（游戏里看物品的“可装备”组件，数据在 @allay/assets 的 creative.json）：盔甲按部位，鞘翅在胸，
 * 雕刻过的南瓜和各种头颅戴在头上，别的都不能穿
 */
export function equipKindOf(id: string): ArmorKind | null {
  return itemEquipSlot(id);
}

/** 盔甲栏里穿着的东西（背包里的人穿上，StructureView.renderPlayer 的 worn） */
export function wornOf(slots: Slots): Record<ArmorKind, string | null> {
  const at = (k: ArmorKind) => slots[ARMOR_START + ARMOR_KINDS.indexOf(k)]?.id ?? null;
  return { head: at('head'), chest: at('chest'), legs: at('legs'), feet: at('feet') };
}

/** 这一格能不能放这个东西（游戏的 Slot.mayPlace）：盔甲格只收对应部位的 */
export function mayPlace(index: number, id: string): boolean {
  const kind = armorKindOf(index);
  return kind === null || equipKindOf(id) === kind;
}

/** 这一格最多放几个（游戏的 Slot.getMaxStackSize(stack)）：盔甲格 1，其余按物品 */
export function slotLimit(index: number, id: string): number {
  return armorKindOf(index) ? 1 : maxStack(id);
}
/** 快捷栏格数 */
export const HOTBAR_SIZE = 9;

/** 一叠：物品 ID、数量（1 到这个物品的最大堆叠数）和组件（药水、附魔书这些；见 @allay/assets 的 StackComponents） */
export interface Stack {
  id: string;
  count: number;
  components?: StackComponents;
}

/** 同一种东西（能叠在一起）：ID 和组件都相同 */
export function sameItem(a: { id: string; components?: StackComponents } | null | undefined, b: { id: string; components?: StackComponents } | null | undefined): boolean {
  return !!a && !!b && stackKey(a) === stackKey(b);
}

/** 同一种东西换个数量（组件照抄） */
export function withCount(s: { id: string; components?: StackComponents }, count: number): Stack {
  return s.components ? { id: s.id, count, components: s.components } : { id: s.id, count };
}

export type Slots = readonly (Stack | null)[];

/** 最大堆叠数（游戏的 max_stack_size：有耐久的、盔甲、药水、床、潜影盒这些 1；告示牌、旗帜、末影珍珠这些 16；其余 64） */
export function maxStack(id: string): number {
  return itemMaxStack(id);
}

export interface InventoryState {
  slots: (Stack | null)[];
  /** 手里拿的是快捷栏的第几格（0–8） */
  selected: number;
}

export function emptyInventory(): InventoryState {
  return { slots: Array.from({ length: INVENTORY_SIZE }, () => null), selected: 0 };
}

export const isHotbarSlot = (i: number): boolean => i >= 0 && i < HOTBAR_SIZE;

/** 手里的方块（选中的快捷栏格；空格为 null） */
export function heldItem(inv: InventoryState): string | null {
  return inv.slots[inv.selected]?.id ?? null;
}

/** 选格：数字键 1–9 对应 0–8 */
export function selectSlot(inv: InventoryState, slot: number): InventoryState {
  return isHotbarSlot(slot) ? { ...inv, selected: slot } : inv;
}

/**
 * 滚轮：往下滚（deltaY > 0）选右边一格，往上滚选左边一格，两头循环。
 * 游戏按滚动的符号每次走一格（ScrollWheelHandler：新格 = 当前格 − sign(滚动量)，滚轮向上为正）
 */
export function scrollSlot(inv: InventoryState, deltaY: number): InventoryState {
  if (deltaY === 0) return inv;
  const step = deltaY > 0 ? 1 : -1;
  return { ...inv, selected: (((inv.selected + step) % HOTBAR_SIZE) + HOTBAR_SIZE) % HOTBAR_SIZE };
}

/** 第一个装着这个方块的格（只找快捷栏和背包；找不到为 −1） */
function findSlot(slots: Slots, id: string): number {
  return slots.slice(0, MAIN_SIZE).findIndex((s) => !!s && s.id === id && !s.components);
}

/** 第一个空格（只找快捷栏和背包；找不到为 −1） */
function freeSlot(slots: Slots): number {
  return slots.slice(0, MAIN_SIZE).findIndex((s) => s === null);
}

/**
 * 放东西用的快捷栏格：从选中的那格往右（循环）找第一个空格；都不空时就是选中的那格
 * （游戏里第二轮找“没附魔的”，方块都没附魔，所以就是选中的那格）
 */
export function suitableHotbarSlot(inv: InventoryState): number {
  for (let k = 0; k < HOTBAR_SIZE; k++) {
    const i = (inv.selected + k) % HOTBAR_SIZE;
    if (inv.slots[i] === null) return i;
  }
  return inv.selected;
}

/**
 * 中键选取方块（创造模式）：
 * 1. 快捷栏里已经有：切到那一格；
 * 2. 背包里（快捷栏外）有：和一个合适的快捷栏格交换，并选中它；
 * 3. 都没有：放进合适的快捷栏格（选中它）；那一格原来有东西时挪到背包的第一个空格（背包满了就丢掉）
 */
export function pickBlock(inv: InventoryState, id: string, mode: GameMode = 'creative'): InventoryState {
  const slots = [...inv.slots];
  const existing = findSlot(slots, id);
  if (existing !== -1 && isHotbarSlot(existing)) return { slots, selected: existing };
  // 生存模式：背包里没有就什么都不做（游戏只在创造模式凭空给）
  if (existing === -1 && mode === 'survival') return inv;
  const target = suitableHotbarSlot(inv);
  if (existing !== -1) {
    const tmp = slots[target] ?? null;
    slots[target] = slots[existing] ?? null;
    slots[existing] = tmp;
    return { slots, selected: target };
  }
  if (slots[target] !== null) {
    const free = freeSlot(slots);
    if (free !== -1) slots[free] = slots[target] ?? null;
  }
  slots[target] = { id, count: 1 };
  return { slots, selected: target };
}

/** 放进某一格（方块面板点选时放进手里的那格，数量 1） */
export function setSlot(inv: InventoryState, slot: number, id: string | null): InventoryState {
  return setStack(inv, slot, id ? { id, count: 1 } : null);
}

/** 放一叠进某一格 */
export function setStack(inv: InventoryState, slot: number, stack: Stack | null): InventoryState {
  if (slot < 0 || slot >= INVENTORY_SIZE) return inv;
  const slots = [...inv.slots];
  slots[slot] = stack && stack.count > 0 ? withCount(stack, Math.min(stack.count, slotLimit(slot, stack.id))) : null;
  return { ...inv, slots };
}

/** 放下一个方块之后（游戏的 BlockItem.place）：创造模式不少；生存模式手里那叠少一个，用完就空了 */
export function consumeHeld(inv: InventoryState, mode: GameMode): InventoryState {
  if (mode === 'creative') return inv;
  const cur = inv.slots[inv.selected];
  if (!cur) return inv;
  return setStack(inv, inv.selected, cur.count > 1 ? withCount(cur, cur.count - 1) : null);
}

/** 切换手持物品时上方显示名字的时长（tick）：游戏里 40 × 通知显示时间（默认 1） */
export const ITEM_NAME_TICKS = 40;
/** 名字在最后这么多 tick 里淡出（不透明度 = 剩余 tick × 256 / 10，最多 255） */
export const ITEM_NAME_FADE_TICKS = 10;

/** 名字的不透明度（0–1）：elapsedTicks 是从切换起过了几个 tick */
export function itemNameAlpha(elapsedTicks: number): number {
  const remaining = ITEM_NAME_TICKS - Math.floor(Math.max(0, elapsedTicks));
  if (remaining <= 0) return 0;
  return Math.min(255, Math.floor((remaining * 256) / ITEM_NAME_FADE_TICKS)) / 255;
}

// ---- 界面用的状态 ----

export const useInventory = create<
  InventoryState & {
    /** 上次切换手持物品的时刻（performance.now），名字从这时开始显示 */
    changedAt: number;
    /** 游戏模式：创造模式凭空拿东西、能飞；生存模式只用背包里有的 */
    mode: GameMode;
    /** 背包里玩家的皮肤（和 skin 参数同样的值） */
    skin: SkinValue;
  }
>(() => ({ ...emptyInventory(), changedAt: -Infinity, mode: 'creative', skin: DEFAULT_SKIN }));

/** 改背包；手里的东西变了就记下时刻（名字重新显示） */
export function updateInventory(fn: (inv: InventoryState) => InventoryState): void {
  const cur = useInventory.getState();
  const next = fn({ slots: cur.slots, selected: cur.selected });
  const changed = heldItem(next) !== heldItem(cur);
  useInventory.setState({ slots: next.slots, selected: next.selected, ...(changed ? { changedAt: performance.now() } : {}) });
}

/**
 * 随结构保存的物品栏（主控 2026-12-08 定的格式；`structures:save` / `structures:read` 的可选字段 `inventory`，store.ts 存和读时转换）。
 * armor 按游戏的顺序：脚、腿、胸、头（下标 36–39）。合成格不存：游戏关界面时放回背包，保存时界面是关着的。
 */
/** 就是后端的 StructureInventory（shared/structures） */
export type SavedInventory = StructureInventory;

const SAVED_ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
/** 存的格式只收这种 ID、数量 1–64（后端的 StructureInventorySchema）；不合的那一格存成空，免得整个保存失败 */
const copyStack = (s: Stack | null | undefined): Stack | null => {
  if (!s || !SAVED_ID.test(s.id) || !Number.isFinite(s.count) || s.count < 1) return null;
  const c = s.components ? StackComponentsSchema.safeParse(s.components) : null;
  return withCount(c?.success ? { id: s.id, components: c.data } : { id: s.id }, Math.min(Math.trunc(s.count), 64));
};

export function toSavedInventory(inv: InventoryState, mode: GameMode, skin: SkinValue = DEFAULT_SKIN): SavedInventory {
  const at = (i: number) => copyStack(inv.slots[i]);
  return {
    hotbar: Array.from({ length: HOTBAR_SIZE }, (_, i) => at(i)),
    main: Array.from({ length: MAIN_SIZE - HOTBAR_SIZE }, (_, i) => at(HOTBAR_SIZE + i)),
    armor: Array.from({ length: 4 }, (_, i) => at(ARMOR_START + i)),
    offhand: at(OFFHAND),
    selected: inv.selected,
    mode,
    skin: { ...skin },
  };
}

/**
 * 读回来的物品栏：数量夹到 1 到这一格放得下的最大数，盔甲格放不了的、ID 不像 ID 的丢掉，选中格夹到 0–8；数组长度不对时缺的当空格、多的不要
 */
export function fromSavedInventory(saved: SavedInventory): { inv: InventoryState; mode: GameMode; skin: SkinValue } {
  const inv = emptyInventory();
  const put = (i: number, s: Stack | null | undefined) => {
    if (!s || typeof s.id !== 'string' || !SAVED_ID.test(s.id) || !Number.isFinite(s.count)) return;
    if (!mayPlace(i, s.id)) return;
    const c = s.components ? StackComponentsSchema.safeParse(s.components) : null;
    if (c && !c.success) return;
    inv.slots[i] = withCount(c ? { id: s.id, components: c.data } : { id: s.id }, Math.min(Math.max(1, Math.trunc(s.count)), slotLimit(i, s.id)));
  };
  for (let i = 0; i < HOTBAR_SIZE; i++) put(i, saved.hotbar[i]);
  for (let i = 0; i < MAIN_SIZE - HOTBAR_SIZE; i++) put(HOTBAR_SIZE + i, saved.main[i]);
  for (let i = 0; i < 4; i++) put(ARMOR_START + i, saved.armor[i]);
  put(OFFHAND, saved.offhand);
  inv.selected = Number.isInteger(saved.selected) ? Math.min(Math.max(saved.selected, 0), HOTBAR_SIZE - 1) : 0;
  // 旧的存档没有皮肤：用粗手臂的默认皮肤
  return { inv, mode: saved.mode === 'survival' ? 'survival' : 'creative', skin: saved.skin ? { ...saved.skin } : DEFAULT_SKIN };
}
