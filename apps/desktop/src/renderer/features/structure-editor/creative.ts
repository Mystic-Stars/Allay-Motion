// 第一人称的创造模式物品栏（E；用户 2026-12-08“和 Minecraft Java 版一模一样”）。纯函数，单元测试直接测。
// 依据：游戏 26.1.2 代码（本机核对），只写数值和规则：
// - 界面 195 × 136 界面像素，居中；标签页 26 × 32，第 c 列在 x = 27c（靠右的 x = 195 − 27 × (7 − c) + 1），
//   上排画在 y = −28、下排在 y = 136 − 4；图标在标签页里 (13 − 8, 16 − 8 ± 1)（上排 +1、下排 −1）；
// - 物品格 9 × 5，第 r 行第 c 列在 (9 + 18c, 18 + 18r)；快捷栏一行在 y = 112；滚动条在 (175, 18)，12 × 15，可移动 95；
//   可滚的行数 = ⌈物品数 / 9⌉ − 5，滚到第 round(滚动比例 × 可滚行数) 行，滚轮一格 = 1 / 可滚行数；
// - “物品栏”标签：背包 27 格在 (9 + 18c, 54 + 18r)，快捷栏在 y = 112，销毁格在 (173, 112)；不显示标题；
// - 标题在 (8, 6)，颜色 #404040 不带投影；搜索框在 (82, 6)，80 × 9，白字；
// - 鼠标悬停的格子画 slot_highlight_back / front（格子左上 −4，24 × 24）；
// - 点击规则见各函数。拖动均分（按住拖过几格平分）没做。
import { clickOutside as outside, clickSlot, closeScreen, quickMove, swapWith, type ScreenState } from './container';
import type { CreativeCategory, CreativeStack } from '@allay/assets';
import { MAIN_SIZE, maxStack, sameItem, withCount, type Stack } from './inventory';

export type { ScreenState } from './container';

export const IMAGE_W = 195;
export const IMAGE_H = 136;
export const TAB_W = 26;
export const TAB_H = 32;
export const ROWS = 5;
export const COLS = 9;
export const SCROLLER = { x: 175, y: 18, w: 12, h: 15, travel: 112 - 17 };

export type TabType = 'category' | 'hotbar' | 'search' | 'inventory';

export interface CreativeTab {
  key: string;
  row: 'top' | 'bottom';
  column: number;
  alignedRight: boolean;
  type: TabType;
  /** 标签页图标（物品或方块 ID） */
  icon: string;
  /** 背景贴图（textures/gui/container/creative_inventory/tab_<名字>.png） */
  background: 'items' | 'item_search' | 'inventory';
  showTitle: boolean;
  /** 类别标签页：游戏的哪一页（内容见 @allay/assets 的 creativeTabItems）；别的标签页为 null */
  category: CreativeCategory | null;
}

/**
 * 标签页（顺序照游戏注册的顺序；“管理员用品”只在有权限时出现，编辑器里没有）。
 * 上排：建筑方块、染色方块、自然方块、功能方块、红石方块，靠右的已保存的快捷栏、搜索；
 * 下排：工具与实用物品、战斗用品、食物与饮品、原材料、刷怪蛋，靠右的生存模式物品栏
 */
export const TABS: readonly CreativeTab[] = [
  { key: 'building', row: 'top', column: 0, alignedRight: false, type: 'category', icon: 'minecraft:bricks', background: 'items', showTitle: true, category: 'building' },
  { key: 'colored', row: 'top', column: 1, alignedRight: false, type: 'category', icon: 'minecraft:cyan_wool', background: 'items', showTitle: true, category: 'colored' },
  { key: 'natural', row: 'top', column: 2, alignedRight: false, type: 'category', icon: 'minecraft:grass_block', background: 'items', showTitle: true, category: 'natural' },
  { key: 'functional', row: 'top', column: 3, alignedRight: false, type: 'category', icon: 'minecraft:oak_sign', background: 'items', showTitle: true, category: 'functional' },
  { key: 'redstone', row: 'top', column: 4, alignedRight: false, type: 'category', icon: 'minecraft:redstone', background: 'items', showTitle: true, category: 'redstone' },
  { key: 'hotbar', row: 'top', column: 5, alignedRight: true, type: 'hotbar', icon: 'minecraft:bookshelf', background: 'items', showTitle: true, category: null },
  { key: 'search', row: 'top', column: 6, alignedRight: true, type: 'search', icon: 'minecraft:compass', background: 'item_search', showTitle: true, category: null },
  { key: 'tools', row: 'bottom', column: 0, alignedRight: false, type: 'category', icon: 'minecraft:diamond_pickaxe', background: 'items', showTitle: true, category: 'tools' },
  { key: 'combat', row: 'bottom', column: 1, alignedRight: false, type: 'category', icon: 'minecraft:netherite_sword', background: 'items', showTitle: true, category: 'combat' },
  { key: 'food', row: 'bottom', column: 2, alignedRight: false, type: 'category', icon: 'minecraft:golden_apple', background: 'items', showTitle: true, category: 'food' },
  { key: 'ingredients', row: 'bottom', column: 3, alignedRight: false, type: 'category', icon: 'minecraft:iron_ingot', background: 'items', showTitle: true, category: 'ingredients' },
  { key: 'spawnEggs', row: 'bottom', column: 4, alignedRight: false, type: 'category', icon: 'minecraft:creeper_spawn_egg', background: 'items', showTitle: true, category: 'spawnEggs' },
  { key: 'inventory', row: 'bottom', column: 6, alignedRight: true, type: 'inventory', icon: 'minecraft:chest', background: 'inventory', showTitle: false, category: null },
];

/** 标签页相对界面左上角的位置（getTabX / getTabY 用来判断点击；画的时候上排在 −28、下排在 136 − 4） */
export function tabX(tab: CreativeTab): number {
  return tab.alignedRight ? IMAGE_W - 27 * (7 - tab.column) + 1 : 27 * tab.column;
}
export function tabDrawY(tab: CreativeTab): number {
  return tab.row === 'top' ? -28 : IMAGE_H - 4;
}
export function tabHitY(tab: CreativeTab): number {
  return tab.row === 'top' ? -32 : IMAGE_H;
}
/** 标签页图标的左上角（相对界面） */
export function tabIcon(tab: CreativeTab): { x: number; y: number } {
  return { x: tabX(tab) + 13 - 8, y: tabDrawY(tab) + 16 - 8 + (tab.row === 'top' ? 1 : -1) };
}
/** 鼠标在不在这个标签页上（点击：整块 26 × 32，两边都含） */
export function tabHit(tab: CreativeTab, mx: number, my: number): boolean {
  const x = tabX(tab);
  const y = tabHitY(tab);
  return mx >= x && mx <= x + TAB_W && my >= y && my <= y + TAB_H;
}

// ---- 滚动 ----

/** 能往下滚的行数（物品数不到 45 时 ≤ 0） */
export function scrollRows(itemCount: number): number {
  return Math.ceil(itemCount / COLS) - ROWS;
}
/** 滚动比例对应的第一行 */
export function rowForScroll(scroll: number, itemCount: number): number {
  return Math.max(Math.trunc(scroll * scrollRows(itemCount) + 0.5), 0);
}
/** 滚轮：滚动比例 −= 滚动量 / 可滚行数（向上滚为正），钳到 0–1 */
export function scrollByWheel(scroll: number, wheel: number, itemCount: number): number {
  const rows = scrollRows(itemCount);
  if (rows <= 0) return 0;
  return Math.min(1, Math.max(0, scroll - wheel / rows));
}
/** 滚动条滑块的 y（相对界面） */
export function scrollerY(scroll: number): number {
  return SCROLLER.y + Math.trunc(SCROLLER.travel * scroll);
}
/** 拖滚动条：鼠标 y（相对界面）→ 滚动比例（游戏：(my − 18 − 7.5) / (130 − 18 − 15)） */
export function scrollFromDrag(my: number): number {
  return Math.min(1, Math.max(0, (my - SCROLLER.y - 7.5) / (SCROLLER.y + 112 - SCROLLER.y - 15)));
}

// ---- 格子 ----

/** 一格：creative 是物品格（第 index 个可见格），player 是背包里第 index 格（0–8 快捷栏），destroy 是销毁格 */
export type SlotRef = { kind: 'creative'; index: number; x: number; y: number } | { kind: 'player'; index: number; x: number; y: number } | { kind: 'destroy'; x: number; y: number };

/** 这个标签页里所有的格（相对界面的左上角） */
export function slotsOf(tab: CreativeTab): SlotRef[] {
  const out: SlotRef[] = [];
  if (tab.type === 'inventory') {
    // 盔甲格两列两行（头 54,6、胸 54,33、腿 108,6、脚 108,33），副手 (35, 20)：游戏的 CreativeModeInventoryScreen.selectTab
    for (const [index, x, y] of [[39, 54, 6], [38, 54, 33], [37, 108, 6], [36, 108, 33], [40, 35, 20]] as const) out.push({ kind: 'player', index, x, y });
    for (let i = 9; i < MAIN_SIZE; i++) out.push({ kind: 'player', index: i, x: 9 + ((i - 9) % 9) * 18, y: 54 + Math.floor((i - 9) / 9) * 18 });
    for (let i = 0; i < 9; i++) out.push({ kind: 'player', index: i, x: 9 + i * 18, y: 112 });
    out.push({ kind: 'destroy', x: 173, y: 112 });
    return out;
  }
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) out.push({ kind: 'creative', index: r * COLS + c, x: 9 + c * 18, y: 18 + r * 18 });
  for (let i = 0; i < 9; i++) out.push({ kind: 'player', index: i, x: 9 + i * 18, y: 112 });
  return out;
}

/** 鼠标下的格（格子是 16 × 16，判断范围是 [x − 1, x + 17)，和游戏的 isHovering 一样） */
export function slotAt(tab: CreativeTab, mx: number, my: number): SlotRef | null {
  return slotsOf(tab).find((s) => mx >= s.x - 1 && mx < s.x + 17 && my >= s.y - 1 && my < s.y + 17) ?? null;
}

/** 物品格第 index 格显示的物品（滚动后的） */
export function creativeItem(items: readonly CreativeStack[], scroll: number, index: number): CreativeStack | null {
  const row = rowForScroll(scroll, items.length);
  return items[index + row * COLS] ?? null;
}

// ---- 点击（carried 是鼠标上拿着的一叠） ----

const full = (s: CreativeStack): Stack => withCount(s, maxStack(s.id));
const one = (s: CreativeStack): Stack => withCount(s, 1);

/**
 * 点物品格（类别、搜索标签页里的那些）：
 * - 手上拿着同一种：左键 +1（Shift 直接满堆），右键 −1；
 * - 手上空、格里有：拿起 1 个（Shift 拿满堆）；
 * - 其余：左键把手上的东西删掉，右键手上的 −1
 */
export function clickCreative(s: ScreenState, item: CreativeStack | null, button: 0 | 1, shift: boolean): ScreenState {
  const c = s.carried;
  if (c && item && sameItem(c, item)) {
    if (button === 0) return { ...s, carried: withCount(c, shift ? maxStack(c.id) : Math.min(maxStack(c.id), c.count + 1)) };
    return { ...s, carried: c.count > 1 ? withCount(c, c.count - 1) : null };
  }
  if (item && !c) return { ...s, carried: shift ? full(item) : one(item) };
  if (button === 0) return { ...s, carried: null };
  return { ...s, carried: c && c.count > 1 ? withCount(c, c.count - 1) : null };
}

/** 中键点物品格：手上空时拿起满堆 */
export function cloneCreative(s: ScreenState, item: CreativeStack | null): ScreenState {
  return !s.carried && item ? { ...s, carried: full(item) } : s;
}

/** 悬停在物品格上按数字键 n（1–9）：快捷栏第 n 格变成这个物品的满堆 */
export function swapCreative(s: ScreenState, item: CreativeStack | null, hotbar: number): ScreenState {
  if (!item || hotbar < 0 || hotbar > 8) return s;
  const slots = [...s.inv.slots];
  slots[hotbar] = full(item);
  return { ...s, inv: { ...s.inv, slots } };
}

/** 点背包里的格（普通容器的规则，见 container.ts 的 clickSlot） */
export function clickPlayer(s: ScreenState, index: number, button: 0 | 1): ScreenState {
  return clickSlot(s, index, button, []);
}

/** 在类别标签页 Shift 点快捷栏那一行：清掉那一格（游戏的 ItemPickerMenu.quickMoveStack） */
export function shiftClearHotbar(s: ScreenState, index: number): ScreenState {
  const slots = [...s.inv.slots];
  slots[index] = null;
  return { ...s, inv: { ...s.inv, slots } };
}

/** “物品栏”标签页里 Shift 点一格：照生存背包的规则（游戏这里用的就是玩家的 InventoryMenu，见 container.ts 的 quickMove） */
export function shiftMovePlayer(s: ScreenState, index: number): ScreenState {
  return quickMove(s, index, []);
}

/** 悬停在背包格上按数字键 n：和快捷栏第 n 格交换（F 换副手：n = 40） */
export function swapPlayer(s: ScreenState, index: number, hotbar: number): ScreenState {
  return swapWith(s, index, hotbar, []);
}

/** 销毁格：左键删掉手上的东西；Shift 点它清空整个背包 */
export function clickDestroy(s: ScreenState, shift: boolean): ScreenState {
  if (shift) return { inv: { ...s.inv, slots: s.inv.slots.map(() => null) }, carried: s.carried };
  return { ...s, carried: null };
}

/** 点在界面外面：左键丢掉整叠，右键丢一个（编辑器里丢掉就是没了） */
export const clickOutside = outside;

/** 关掉界面时手上还拿着：游戏里放回背包（placeItemBackInInventory），放不下才丢 */
export function returnCarried(s: ScreenState): ScreenState {
  return closeScreen(s);
}

/** 搜索：名字（两种语言）或 ID 里含这些字（不分大小写） */
export function searchItems(all: readonly { stack: CreativeStack; zh: string; en: string }[], query: string): CreativeStack[] {
  const q = query.trim().toLowerCase();
  if (!q) return all.map((b) => b.stack);
  return all.filter((b) => b.stack.id.toLowerCase().includes(q) || b.zh.toLowerCase().includes(q) || b.en.toLowerCase().includes(q)).map((b) => b.stack);
}
