// 玩家背包界面（生存背包、创造模式物品栏的“物品栏”标签页）共用的点击规则和 2 × 2 合成。
// 规则依据：游戏 26.1.2 代码（本机核对）——AbstractContainerMenu.doClick（左右键、交换）、InventoryMenu.quickMoveStack（Shift 点）、
// AbstractContainerMenu.moveItemStackTo、Slot.tryRemove / safeInsert、ResultSlot（结果格只能拿、拿走时每个合成格少一个），
// 这里只写规则，格子的下标见 inventory.ts。
import { matchCrafting, type Recipe } from '../../../shared/recipes';
import { CRAFT_SIZE, CRAFT_START, MAIN_SIZE, OFFHAND, equipKindOf, maxStack, mayPlace, sameItem, slotLimit, withCount, type InventoryState, type Stack } from './inventory';

/** 界面状态：背包（含盔甲、副手、合成格）和手上拿着的 */
export interface ScreenState {
  inv: InventoryState;
  carried: Stack | null;
}

/** 一格：背包里的第几格，或合成的结果格 */
export type Addr = number | 'result';

// ---- 合成 ----

/** 2 × 2 合成格现在能合成出的东西。配方由主进程从用户游戏 jar 读出、展开好标签（recipes:list），匹配用共享的 matchCrafting */
export function craftOutput(inv: InventoryState, recipes: readonly Recipe[]): Stack | null {
  const r = matchCrafting(inv.slots.slice(CRAFT_START, CRAFT_START + CRAFT_SIZE), recipes);
  return r ? withCount(r, r.count) : null;
}

/** 拿走结果：每个合成格少一个（游戏的 ResultSlot.onTake → 配方的剩余物品；方块没有剩余物品） */
function consumeCraft(slots: (Stack | null)[]): void {
  for (let i = CRAFT_START; i < CRAFT_START + CRAFT_SIZE; i++) {
    const c = slots[i];
    if (c) slots[i] = c.count > 1 ? withCount(c, c.count - 1) : null;
  }
}

// ---- 点击 ----

const norm = (x: Stack | null): Stack | null => (x && x.count > 0 ? x : null);

/**
 * 左键（button 0）、右键（1）点一格（游戏的 doClick PICKUP）：
 * - 格里空：手上有、能放就放（左键整叠、右键一个，不超过这一格的上限）；
 * - 手上空：拿起（左键整叠、右键一半向上取整）；
 * - 都有、能放：同一种就往里放（左键整叠、右键一个），不同就交换（手上的数量不超过这一格的上限时）；
 * - 都有、不能放（结果格、不收这种东西的盔甲格）：同一种就把格里的整叠拿到手上（放得下时）。
 * 结果格拿走时每个合成格少一个；右键拿一半时另一半没了（结果按合成格重新算），和游戏一样。
 */
export function clickSlot(s: ScreenState, addr: Addr, button: 0 | 1, recipes: readonly Recipe[]): ScreenState {
  const slots = [...s.inv.slots];
  const c = s.carried;
  if (addr === 'result') {
    const r = craftOutput(s.inv, recipes);
    if (!r) return s;
    if (!c) {
      const take = button === 0 ? r.count : Math.ceil(r.count / 2);
      consumeCraft(slots);
      return { inv: { ...s.inv, slots }, carried: withCount(r, take) };
    }
    if (sameItem(c, r) && maxStack(c.id) - c.count >= r.count) {
      consumeCraft(slots);
      return { inv: { ...s.inv, slots }, carried: withCount(c, c.count + r.count) };
    }
    return s;
  }
  const cur = slots[addr] ?? null;
  const done = (slot: Stack | null, carried: Stack | null): ScreenState => {
    slots[addr] = norm(slot);
    return { inv: { ...s.inv, slots }, carried: norm(carried) };
  };
  if (!cur) {
    if (!c || !mayPlace(addr, c.id)) return s;
    const n = Math.min(button === 0 ? c.count : 1, slotLimit(addr, c.id));
    return done(withCount(c, n), withCount(c, c.count - n));
  }
  if (!c) {
    const take = button === 0 ? cur.count : Math.ceil(cur.count / 2);
    return done(withCount(cur, cur.count - take), withCount(cur, take));
  }
  if (mayPlace(addr, c.id)) {
    if (sameItem(cur, c)) {
      const n = Math.min(button === 0 ? c.count : 1, slotLimit(addr, c.id) - cur.count);
      if (n <= 0) return s;
      return done(withCount(cur, cur.count + n), withCount(c, c.count - n));
    }
    if (c.count <= slotLimit(addr, c.id)) return done(c, cur);
    return s;
  }
  if (sameItem(cur, c) && maxStack(c.id) - c.count >= cur.count) return done(null, withCount(c, c.count + cur.count));
  return s;
}

/** 把一叠挪进一串格（游戏的 moveItemStackTo）：先往同种没满的格里补，再放进第一个能放的空格；返回剩下的 */
function moveInto(slots: (Stack | null)[], stack: Stack, order: readonly number[]): Stack | null {
  let left = stack.count;
  if (maxStack(stack.id) > 1)
    for (const i of order) {
      const t = slots[i];
      if (left <= 0) break;
      if (t && sameItem(t, stack)) {
        const n = Math.min(left, slotLimit(i, t.id) - t.count);
        if (n > 0) {
          slots[i] = withCount(t, t.count + n);
          left -= n;
        }
      }
    }
  if (left > 0)
    for (const i of order)
      if (!slots[i] && mayPlace(i, stack.id)) {
        const n = Math.min(left, slotLimit(i, stack.id));
        slots[i] = withCount(stack, n);
        left -= n;
        break;
      }
  return left > 0 ? withCount(stack, left) : null;
}

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
/** 界面里“背包 + 快捷栏”的顺序（游戏界面的格 9–44：背包 9–35 在前，快捷栏 0–8 在后） */
const INV_THEN_HOTBAR = [...range(9, MAIN_SIZE), ...range(0, 9)];

/**
 * Shift 点一格（游戏的 InventoryMenu.quickMoveStack，doClick 里对同一格重复到挪不动为止）：
 * - 结果格：一直合成，倒着放进快捷栏和背包（快捷栏右边先），放不下的那份丢掉；
 * - 合成格、盔甲格、副手：放进背包、快捷栏；
 * - 能穿的东西（南瓜、头颅）且那个盔甲格空着：穿上；
 * - 背包 ↔ 快捷栏。
 */
export function quickMove(s: ScreenState, addr: Addr, recipes: readonly Recipe[]): ScreenState {
  const slots = [...s.inv.slots];
  if (addr === 'result') {
    let inv = { ...s.inv, slots };
    for (let guard = 0; guard < 64 * 4; guard++) {
      const r = craftOutput(inv, recipes);
      if (!r) break;
      const left = moveInto(slots, r, [...INV_THEN_HOTBAR].reverse());
      if (left && left.count === r.count) break;
      consumeCraft(slots);
      inv = { ...inv, slots };
      if (left) break;
    }
    return { ...s, inv: { ...s.inv, slots } };
  }
  const cur = slots[addr];
  if (!cur) return s;
  let order: number[];
  const eq = equipKindOf(cur.id);
  if (addr >= CRAFT_START || (addr >= MAIN_SIZE && addr < OFFHAND)) order = INV_THEN_HOTBAR;
  else if (eq === 'head' && !slots[39]) order = [39];
  else if (addr >= 9 && addr < MAIN_SIZE) order = range(0, 9);
  else if (addr < 9) order = range(9, MAIN_SIZE);
  else order = INV_THEN_HOTBAR;
  slots[addr] = moveInto(slots, cur, order);
  return { ...s, inv: { ...s.inv, slots } };
}

/**
 * 悬停时按数字键（快捷栏第 key 格）或 F（副手，key = 40）：和那一格交换（游戏的 doClick SWAP）。
 * 结果格：那一格空着时把结果拿过去（合成格各少一个）。放不进的（盔甲格收不了的）不动；那一格的东西比这一格的上限多时只放上限个。
 */
export function swapWith(s: ScreenState, addr: Addr, key: number, recipes: readonly Recipe[]): ScreenState {
  if (!((key >= 0 && key < 9) || key === OFFHAND) || addr === key) return s;
  const slots = [...s.inv.slots];
  const src = slots[key] ?? null;
  if (addr === 'result') {
    const r = craftOutput(s.inv, recipes);
    if (!r || src) return s;
    slots[key] = r;
    consumeCraft(slots);
    return { ...s, inv: { ...s.inv, slots } };
  }
  const tgt = slots[addr] ?? null;
  if (!src && !tgt) return s;
  if (!src) {
    slots[key] = tgt;
    slots[addr] = null;
  } else if (!mayPlace(addr, src.id)) {
    return s;
  } else {
    const lim = slotLimit(addr, src.id);
    if (src.count > lim) {
      slots[addr] = withCount(src, lim);
      slots[key] = withCount(src, src.count - lim);
      // 换下来的那叠放回背包，放不下就丢掉（游戏里丢到地上）
      if (tgt) moveInto(slots, tgt, range(0, MAIN_SIZE));
    } else {
      slots[addr] = src;
      slots[key] = tgt;
    }
  }
  return { ...s, inv: { ...s.inv, slots } };
}

/** 点在界面外面：左键丢掉整叠，右键丢一个（编辑器里丢掉就是没了） */
export function clickOutside(s: ScreenState, button: 0 | 1): ScreenState {
  const c = s.carried;
  if (!c) return s;
  if (button === 0) return { ...s, carried: null };
  return { ...s, carried: c.count > 1 ? withCount(c, c.count - 1) : null };
}

/**
 * 放回背包（游戏的 Inventory.placeItemBackInInventory）：反复找“还放得下的同种格”（先看选中的快捷栏格、再副手、再 0–35），
 * 没有就找第一个空格（0–35），直到放完；都放不下的丢掉
 */
export function placeBack(slots: (Stack | null)[], selected: number, stack: Stack): void {
  let left = stack.count;
  const room = (i: number) => {
    const t = slots[i];
    return !!t && sameItem(t, stack) && t.count < maxStack(t.id);
  };
  while (left > 0) {
    let i = room(selected) ? selected : room(OFFHAND) ? OFFHAND : range(0, MAIN_SIZE).find(room) ?? -1;
    if (i === -1) i = range(0, MAIN_SIZE).find((k) => !slots[k]) ?? -1;
    if (i === -1) return;
    const t = slots[i];
    const n = Math.min(left, maxStack(stack.id) - (t?.count ?? 0));
    slots[i] = withCount(stack, (t?.count ?? 0) + n);
    left -= n;
  }
}

/**
 * 关掉界面：合成格里的和手上的放回背包（游戏的 InventoryMenu.removed → clearContainer，AbstractContainerMenu.removed →
 * placeItemBackInInventory）
 */
export function closeScreen(s: ScreenState): ScreenState {
  const slots = [...s.inv.slots];
  const back = (st: Stack) => placeBack(slots, s.inv.selected, st);
  for (let i = CRAFT_START; i < CRAFT_START + CRAFT_SIZE; i++) {
    const c = slots[i];
    slots[i] = null;
    if (c) back(c);
  }
  if (s.carried) back(s.carried);
  return { inv: { ...s.inv, slots }, carried: null };
}
