// 方块面板的图标（docs/structures.md 13.3，主控要求）：用烘焙后的模型在视口 Worker 里离屏画成等轴小方块，
// 按（资源栈、方块状态）缓存在内存里；列表滚动时只要看得见的行。烘焙不等视口 Worker，和它的启动同时进行。
// 同一帧里的请求攒成一批（最多 ICON_BATCH 个）：一次烘焙、一次交给 Worker，Worker 先把这一批要的贴图一起取完、
// 再把整批画进一张图传回（以前逐个方块取贴图，每张都要经宿主和主进程往返一次，一屏几十个图标要好几秒）。
import { stackKey, type CreativeStack } from '@allay/assets';
import { bakeStatesForEditor } from '../../engine-host/structure-client';
import { currentStamp } from '../../stores/resourceStore';

/** 图标的像素边长（界面上最大画成 32 像素，按 1.25 倍取） */
export const ICON_PX = 40;
/** 一批最多几个（8 × 8 的一张图） */
export const ICON_BATCH = 64;

/** 一个图标：在某张图里的位置 */
export interface IconSlice {
  sheet: ImageBitmap;
  x: number;
  y: number;
  size: number;
}

export interface IconSheetResult {
  sheet: ImageBitmap;
  cols: number;
  size: number;
  cells: (number | null)[];
  stats: { count: number; textureMs: number; renderMs: number };
}

type Render = (items: { state: string; baked: unknown }[], size: number) => Promise<IconSheetResult>;
type Bake = (states: string[]) => Promise<{ baked: unknown[] }>;

/** 每一批的耗时（毫秒）：烘焙（含读模型 JSON 的往返）、等 Worker 准备好、Worker 里取贴图、渲染、整批从请求到画好 */
export interface IconBatchStat {
  count: number;
  bakeMs: number;
  waitMs: number;
  textureMs: number;
  renderMs: number;
  totalMs: number;
}

let render: Render | null = null;
let bake: Bake = (states) => bakeStatesForEditor(states);
let stamp = '';
const cache = new Map<string, Promise<IconSlice | null>>();
const sheets = new Set<ImageBitmap>();
let pending: { state: string; resolve(b: IconSlice | null): void }[] = [];
let scheduled = false;
const stats: IconBatchStat[] = [];
let schedule: (fn: () => void) => void = (fn) => requestAnimationFrame(() => fn());
let stampOf: () => string = () => currentStamp();

let waiters: ((fn: Render) => void)[] = [];

/** 视口 Worker 挂上时登记画图标的入口；卸下时清（缓存留着，资源栈变了才清） */
export function registerIconRenderer(fn: Render | null): void {
  render = fn;
  if (fn) {
    const w = waiters;
    waiters = [];
    for (const resolve of w) resolve(fn);
  }
}

/** 画图标的入口；Worker 还没准备好时等它（烘焙不用等，先做） */
function renderer(): Promise<Render> {
  return render ? Promise.resolve(render) : new Promise((resolve) => waiters.push(resolve));
}

/** 测试用：换掉烘焙、排程、资源栈 stamp 的来源 */
export function setIconTestHooks(hooks: { bake?: Bake; schedule?: (fn: () => void) => void; stamp?: () => string }): void {
  if (hooks.bake) bake = hooks.bake;
  if (hooks.schedule) schedule = hooks.schedule;
  if (hooks.stamp) stampOf = hooks.stamp;
}

/** 最近的批次统计（最多 50 条，新的在后） */
export function iconStats(): IconBatchStat[] {
  return [...stats];
}

function checkStamp(): void {
  const s = stampOf();
  if (s !== stamp) {
    stamp = s;
    cache.clear();
    itemCache.clear();
    for (const b of sheets) b.close();
    sheets.clear();
  }
}

async function runBatch(batch: { state: string; resolve(b: IconSlice | null): void }[]): Promise<void> {
  const t0 = performance.now();
  try {
    const { baked } = await bake(batch.map((p) => p.state));
    const t1 = performance.now();
    const fn = await renderer();
    const t2 = performance.now();
    const out = await fn(batch.map((p, i) => ({ state: p.state, baked: baked[i] ?? null })), ICON_PX);
    sheets.add(out.sheet);
    batch.forEach((p, i) => {
      const cell = out.cells[i];
      p.resolve(cell === null || cell === undefined ? null : { sheet: out.sheet, x: (cell % out.cols) * out.size, y: Math.floor(cell / out.cols) * out.size, size: out.size });
    });
    stats.push({ count: batch.length, bakeMs: t1 - t0, waitMs: t2 - t1, textureMs: out.stats.textureMs, renderMs: out.stats.renderMs, totalMs: performance.now() - t0 });
    if (stats.length > 50) stats.shift();
  } catch {
    for (const p of batch) p.resolve(null);
  }
}

function flush(): void {
  scheduled = false;
  const all = pending;
  pending = [];
  for (let i = 0; i < all.length; i += ICON_BATCH) void runBatch(all.slice(i, i + ICON_BATCH));
}

/** 一个方块状态的图标；视口还没准备好时先烘焙、等它准备好再画；画不出来时为 null（不缓存，之后再试） */
export function blockIcon(state: string): Promise<IconSlice | null> {
  checkStamp();
  let p = cache.get(state);
  if (!p) {
    p = new Promise<IconSlice | null>((resolve) => pending.push({ state, resolve }));
    cache.set(state, p);
    void p.then((b) => {
      if (!b) cache.delete(state);
    });
    if (!scheduled) {
      scheduled = true;
      schedule(flush);
    }
  }
  return p;
}

// ---- 物品栏里的物品图标（创造物品栏、生存背包；主控 2026-12-09“创造物品栏要做全”） ----
// 按资源栈里的物品定义和模型、物品栏视角画（StructureView.renderItemIcons），和方块图标一样按（资源栈、物品和组件）缓存、按帧攒批。
// 只有特殊模型的物品（床、箱子、旗帜、头颅这些）画不出来：那格为 null，ItemIcon 退回方块图标。

/**
 * 物品图标按格子在屏幕上的实际像素画（游戏也是直接画在屏幕上）：界面倍数是整数，所以平面物品一个贴图像素正好是整数个屏幕像素，
 * 不再缩放。默认 16（一个界面像素一个屏幕像素）
 */
export const ITEM_ICON_PX = 16;

type RenderItems = (stacks: CreativeStack[], size: number) => Promise<IconSheetResult>;
let renderItems: RenderItems | null = null;
let itemWaiters: ((fn: RenderItems) => void)[] = [];
const itemCache = new Map<string, Promise<IconSlice | null>>();
let itemPending: { stack: CreativeStack; px: number; resolve(b: IconSlice | null): void }[] = [];
let itemScheduled = false;

/** 视口 Worker 挂上时登记画物品图标的入口；卸下时清 */
export function registerItemIconRenderer(fn: RenderItems | null): void {
  renderItems = fn;
  if (fn) {
    const w = itemWaiters;
    itemWaiters = [];
    for (const resolve of w) resolve(fn);
  }
}

async function runItemBatch(batch: { stack: CreativeStack; px: number; resolve(b: IconSlice | null): void }[], px: number): Promise<void> {
  try {
    const fn = renderItems ?? (await new Promise<RenderItems>((resolve) => itemWaiters.push(resolve)));
    const out = await fn(batch.map((p) => p.stack), px);
    sheets.add(out.sheet);
    batch.forEach((p, i) => {
      const cell = out.cells[i];
      p.resolve(cell === null || cell === undefined ? null : { sheet: out.sheet, x: (cell % out.cols) * out.size, y: Math.floor(cell / out.cols) * out.size, size: out.size });
    });
  } catch {
    for (const p of batch) p.resolve(null);
  }
}

/** 一叠东西的图标（数量不算在内），边长 px 个屏幕像素；画不出来时为 null（特殊模型的物品会一直是 null，所以留在缓存里） */
export function itemIcon(stack: CreativeStack, px = ITEM_ICON_PX): Promise<IconSlice | null> {
  checkStamp();
  const size = Math.min(256, Math.max(16, Math.round(px)));
  const k = `${size}|${stackKey(stack)}`;
  let p = itemCache.get(k);
  if (!p) {
    p = new Promise<IconSlice | null>((resolve) => itemPending.push({ stack: stack.components ? { id: stack.id, components: stack.components } : { id: stack.id }, px: size, resolve }));
    itemCache.set(k, p);
    if (!itemScheduled) {
      itemScheduled = true;
      schedule(() => {
        itemScheduled = false;
        const all = itemPending;
        itemPending = [];
        const bySize = new Map<number, typeof all>();
        for (const p of all) bySize.set(p.px, [...(bySize.get(p.px) ?? []), p]);
        for (const [px, list] of bySize) for (let i = 0; i < list.length; i += ICON_BATCH) void runItemBatch(list.slice(i, i + ICON_BATCH), px);
      });
    }
  }
  return p;
}
