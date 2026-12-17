// 第一人称的创造模式物品栏（E 打开，E 或 Esc 关；用户 2026-12-08“和 Minecraft Java 版一模一样”）。
// 布局、规则见 creative.ts（依据：游戏 26.1.2 代码，本机核对）。界面贴图运行时从资源栈取（不打包）；没有原版层时第一人称本身不可用。
// 画的顺序照游戏：变暗的背景（0xC0101010 → 0xD0101010 的竖直渐变）→ 没选中的标签页 → 背景图（195 × 136）→ 搜索框 → 滚动条
// → 选中的标签页 → 标题 → 悬停格的底光 → 物品 → 悬停格的顶光 → 手上拿着的东西 → 提示框。
// 各标签页的内容按游戏的顺序（@allay/assets 的 creativeTabItems，主控 2026-12-09“创造物品栏要做全”）。
// 和游戏不一样的地方：“已保存的快捷栏”是空的；拖动均分没做；提示框见 item-tooltip.ts。
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { BlockIcon } from './BlockPalette';
import { creativeCategoryOf, creativeSearchItems, creativeTabItems, type CreativeStack } from '@allay/assets';
import { fallbackName, styledName, useGameLang } from './item-names';
import { tooltipLines, type Lang } from './item-tooltip';
import {
  clickCreative,
  clickDestroy,
  clickOutside,
  clickPlayer,
  cloneCreative,
  creativeItem,
  IMAGE_H,
  IMAGE_W,
  returnCarried,
  scrollByWheel,
  scrollerY,
  scrollFromDrag,
  scrollRows,
  SCROLLER,
  searchItems,
  shiftClearHotbar,
  shiftMovePlayer,
  slotAt,
  slotsOf,
  swapCreative,
  swapPlayer,
  TABS,
  tabDrawY,
  tabHit,
  tabIcon,
  tabX,
  type CreativeTab,
  type ScreenState,
  type SlotRef,
} from './creative';
import { EmptySlotIcon, GameText, GuiImage, ItemStackView, PlayerInInventory, useGameTextWidth, useGuiSprite } from './gui';
import { guiLayout } from './gui-scale';
import { useInventory, withCount, type Stack } from './inventory';

interface CreativeUi {
  open: boolean;
  tab: string;
  scroll: number;
  query: string;
  carried: Stack | null;
}

export const useCreative = create<CreativeUi>(() => ({ open: false, tab: 'building', scroll: 0, query: '', carried: null }));

/** 打开（释放鼠标锁定）；关上时手上拿着的放回背包 */
export function openCreative(): void {
  useCreative.setState({ open: true });
}
export function closeCreative(): void {
  const st = useCreative.getState();
  if (!st.open) return;
  // 回到游戏：重新锁定鼠标（游戏关掉界面时也是这样）
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="structure-editor-viewport"] canvas');
  void canvas?.requestPointerLock?.();
  const r = returnCarried({ inv: { slots: useInventory.getState().slots, selected: useInventory.getState().selected }, carried: st.carried });
  useInventory.setState({ slots: r.inv.slots });
  useCreative.setState({ open: false, carried: null });
}

/** 标签页里的物品（类别：游戏这一页的内容；搜索：全部，按名字和 ID 过滤；其余：没有） */
function itemsOf(tab: CreativeTab, query: string, lang: Lang | null, language: string): readonly CreativeStack[] {
  // 搜索：游戏按当前语言的名字搜；这里也认 ID 和方块面板、物品目录里两种语言的名字
  if (tab.type === 'search') return searchItems(creativeSearchItems().map((stack) => ({ stack, zh: lang ? styledName(stack, lang, language).text : fallbackName(stack, 'zh-CN'), en: fallbackName(stack, lang ? language : 'en') })), query);
  if (tab.type !== 'category' || !tab.category) return [];
  return creativeTabItems(tab.category);
}

/** 标签页图标：方块用模型小图标，物品（指南针、红石等）用原版的物品贴图 */
const ITEM_ICONS: Record<string, string> = {
  'minecraft:oak_sign': 'minecraft:item/oak_sign',
  'minecraft:redstone': 'minecraft:item/redstone',
  'minecraft:compass': 'minecraft:item/compass_00',
  'minecraft:diamond_pickaxe': 'minecraft:item/diamond_pickaxe',
  'minecraft:netherite_sword': 'minecraft:item/netherite_sword',
  'minecraft:golden_apple': 'minecraft:item/golden_apple',
  'minecraft:iron_ingot': 'minecraft:item/iron_ingot',
  'minecraft:creeper_spawn_egg': 'minecraft:item/creeper_spawn_egg',
};

function TabIconView({ id, x, y, u }: { id: string; x: number; y: number; u: number }) {
  const tex = ITEM_ICONS[id];
  const src = useGuiSprite(tex ?? 'minecraft:missing');
  if (tex) return <GuiImage src={src} x={x} y={y} w={16} h={16} u={u} crop={{ sw: 16, sh: 16 }} />;
  return (
    <div className="pointer-events-none absolute" style={{ left: x * u, top: y * u, width: 16 * u, height: 16 * u }}>
      <BlockIcon id={id} size={16 * u} />
    </div>
  );
}

function TabSprite({ tab, selected, left, top, u }: { tab: CreativeTab; selected: boolean; left: number; top: number; u: number }) {
  const n = Math.min(Math.max(tab.column, 0), 6) + 1;
  const src = useGuiSprite(`minecraft:gui/sprites/container/creative_inventory/tab_${tab.row}_${selected ? 'selected' : 'unselected'}_${n}`);
  const icon = tabIcon(tab);
  return (
    <>
      <GuiImage src={src} x={left + tabX(tab)} y={top + tabDrawY(tab)} w={26} h={32} u={u} testId={`creative-tab-${tab.key}`} />
      <TabIconView id={tab.icon} x={left + icon.x} y={top + icon.y} u={u} />
    </>
  );
}

/** 读一个界面贴图的九宫格边宽（.mcmeta 的 gui.scaling.border）；读不到时 0 */
function useNineSlice(id: string): { url: string | null; border: number; w: number; h: number } {
  const url = useGuiSprite(id);
  const [meta, setMeta] = useState({ border: 0, w: 0, h: 0 });
  useEffect(() => {
    let alive = true;
    void window.allay.resources
      .readTexture(id)
      .then(async (r) => {
        if (!r || !alive) return;
        const scaling = (JSON.parse(r.mcmeta ?? '{}') as { gui?: { scaling?: { width?: number; height?: number; border?: number | { left?: number } } } }).gui?.scaling;
        const border = typeof scaling?.border === 'number' ? scaling.border : (scaling?.border?.left ?? 0);
        const bmp = await createImageBitmap(new Blob([r.png.slice()], { type: 'image/png' }));
        if (alive) setMeta({ border, w: bmp.width, h: bmp.height });
        bmp.close();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);
  return { url, ...meta };
}

/** 九宫格贴图（提示框的底和框）：用 CSS 的 border-image 拉伸中间、保留四角 */
function NineSlice({ sprite, x, y, w, h, u }: { sprite: { url: string | null; border: number }; x: number; y: number; w: number; h: number; u: number }) {
  if (!sprite.url || sprite.border <= 0) return null;
  const b = sprite.border;
  return (
    <div
      className="pointer-events-none absolute [image-rendering:pixelated]"
      style={{ left: x * u, top: y * u, width: w * u, height: h * u, borderStyle: 'solid', borderWidth: b * u, borderImageSource: `url(${sprite.url})`, borderImageSlice: `${b} fill`, borderImageRepeat: 'stretch', boxSizing: 'border-box' }}
    />
  );
}

/** 提示框：文字左上角在 (鼠标 + 12, 鼠标 − 12)，放不下时翻到左边（x − 24 − 宽，至少 4）、往上挪；底和框从 (x − 12, y − 12) 起、宽 = 字宽 + 24 */
export function Tooltip({ lines, mx, my, guiW, guiH, u }: { lines: { text: string; color: string }[]; mx: number; my: number; guiW: number; guiH: number; u: number }) {
  const bg = useNineSlice('minecraft:gui/sprites/tooltip/background');
  const frame = useNineSlice('minecraft:gui/sprites/tooltip/frame');
  // 提示框最多两行（名字、所属类别）
  const w0 = useGameTextWidth(lines[0]?.text ?? '');
  const w1 = useGameTextWidth(lines[1]?.text ?? '');
  if (w0 === null || w1 === null) return null;
  const w = Math.max(w0, w1);
  const h = lines.length === 1 ? 8 : lines.length * 10;
  let x = mx + 12;
  let y = my - 12;
  if (x + w > guiW) x = Math.max(x - 24 - w, 4);
  if (y + h + 3 > guiH) y = guiH - h - 3;
  let ly = y;
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="creative-tooltip">
      <NineSlice sprite={bg} x={x - 12} y={y - 12} w={w + 24} h={h + 24} u={u} />
      <NineSlice sprite={frame} x={x - 12} y={y - 12} w={w + 24} h={h + 24} u={u} />
      {lines.map((l, i) => {
        const el = <GameText key={i} text={l.text} x={x} y={ly} u={u} color={l.color} />;
        ly += 10 + (i === 0 ? 2 : 0);
        return el;
      })}
    </div>
  );
}

/** 创造模式物品栏。size 是视口的 CSS 尺寸 */
export function CreativeInventory({ size }: { size: { width: number; height: number } }) {
  const { t, i18n } = useTranslation();
  const ui = useCreative();
  const slots = useInventory((s) => s.slots);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dpr = window.devicePixelRatio || 1;
  const { scale, u, width: guiW, height: guiH } = guiLayout(size.width, size.height, dpr);
  const left = Math.floor((guiW - IMAGE_W) / 2);
  const top = Math.floor((guiH - IMAGE_H) / 2);
  const tab = TABS.find((x) => x.key === ui.tab) ?? TABS[0]!;
  const lang = useGameLang();
  const items = useMemo(() => itemsOf(tab, ui.query, lang, i18n.language), [tab, ui.query, lang, i18n.language]);
  const bgTex = useGuiSprite(`minecraft:gui/container/creative_inventory/tab_${tab.background}`);
  const scroller = useGuiSprite(`minecraft:gui/sprites/container/creative_inventory/${scrollRows(items.length) > 0 ? 'scroller' : 'scroller_disabled'}`);
  const hlBack = useGuiSprite('minecraft:gui/sprites/container/slot_highlight_back');
  const hlFront = useGuiSprite('minecraft:gui/sprites/container/slot_highlight_front');
  const canScroll = tab.type !== 'inventory';
  const rel = mouse ? { x: mouse.x - left, y: mouse.y - top } : null;
  const hovered: SlotRef | null = rel ? slotAt(tab, rel.x, rel.y) : null;
  const tabName = (k: string) => t(`structureEditor.creative.tabs.${k}`);

  // 搜索标签页：输入框拿焦点
  useEffect(() => {
    if (tab.type === 'search') inputRef.current?.focus();
  }, [tab.type, ui.open]);

  const setScreen = (r: ScreenState) => {
    useInventory.setState({ slots: r.inv.slots });
    useCreative.setState({ carried: r.carried });
  };
  const screen = (): ScreenState => ({ inv: { slots: useInventory.getState().slots, selected: useInventory.getState().selected }, carried: useCreative.getState().carried });
  const toGui = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / u, y: (e.clientY - r.top) / u };
  };
  const itemAt = (s: SlotRef) => (s.kind === 'creative' ? creativeItem(items, ui.scroll, s.index) : null);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const m = toGui(e);
    const rx = m.x - left;
    const ry = m.y - top;
    const button = e.button === 2 ? 1 : 0;
    // 标签页
    for (const tb of TABS) {
      if (tabHit(tb, rx, ry)) {
        if (tb.key !== ui.tab) useCreative.setState({ tab: tb.key, scroll: 0 });
        return;
      }
    }
    // 滚动条
    if (canScroll && rx >= SCROLLER.x && rx < SCROLLER.x + 14 && ry >= SCROLLER.y && ry < SCROLLER.y + 112 && scrollRows(items.length) > 0) {
      setDragging(true);
      useCreative.setState({ scroll: scrollFromDrag(ry) });
      return;
    }
    const s = slotAt(tab, rx, ry);
    const outside = rx < 0 || ry < 0 || rx >= IMAGE_W || ry >= IMAGE_H;
    if (!s) {
      if (outside && tab.type !== 'inventory') setScreen(clickOutside(screen(), button));
      if (outside && tab.type === 'inventory' && e.button === 0) setScreen({ ...screen(), carried: null });
      return;
    }
    if (e.button === 1) {
      if (s.kind === 'creative') setScreen(cloneCreative(screen(), itemAt(s)));
      return;
    }
    if (s.kind === 'creative') setScreen(clickCreative(screen(), itemAt(s), button, e.shiftKey));
    else if (s.kind === 'destroy') setScreen(clickDestroy(screen(), e.shiftKey));
    else if (e.shiftKey) setScreen(tab.type === 'inventory' ? shiftMovePlayer(screen(), s.index) : shiftClearHotbar(screen(), s.index));
    else setScreen(clickPlayer(screen(), s.index, button));
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const m = toGui(e);
    setMouse(m);
    if (dragging) useCreative.setState({ scroll: scrollFromDrag(m.y - top) });
  };

  // 键盘：E、Esc 关；悬停时数字键放进快捷栏；T 切到搜索
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = document.activeElement === inputRef.current;
      if (e.key === 'Escape' || (!typing && e.code === 'KeyE')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeCreative();
        return;
      }
      if (typing) return;
      if (/^Digit[1-9]$/.test(e.code) && hovered) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const n = Number(e.code.slice(5)) - 1;
        if (hovered.kind === 'creative') setScreen(swapCreative(screen(), itemAt(hovered), n));
        else if (hovered.kind === 'player') setScreen(swapPlayer(screen(), hovered.index, n));
      } else if (e.code === 'KeyF' && hovered?.kind === 'player') {
        // F：和副手交换（游戏的 swapOffhand 键）
        e.preventDefault();
        e.stopImmediatePropagation();
        setScreen(swapPlayer(screen(), hovered.index, 40));
      } else if (e.code === 'KeyT' && tab.type !== 'search') {
        e.preventDefault();
        e.stopImmediatePropagation();
        useCreative.setState({ tab: 'search', scroll: 0 });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const tooltip = (() => {
    if (!rel || ui.carried) return null;
    for (const tb of TABS) {
      // 标签页的提示：图标那块（x + 3, y + 3, 21 × 27）
      const x = tabX(tb);
      const y = tb.row === 'top' ? -32 : IMAGE_H;
      if (rel.x >= x + 3 - 1 && rel.x < x + 3 + 21 + 1 && rel.y >= y + 3 - 1 && rel.y < y + 3 + 27 + 1) return [{ text: tabName(tb.key), color: '#FFFFFF' }];
    }
    if (!hovered) return null;
    const stack = hovered.kind === 'creative' ? itemAt(hovered) : hovered.kind === 'player' ? (slots[hovered.index] ?? null) : null;
    if (!stack) return null;
    // 搜索、物品栏标签页里加上所属的类别（蓝色 #5555FF）
    const cat = tab.type !== 'category' ? creativeCategoryOf(stack.id) : null;
    return tooltipLines(stack, lang, fallbackName(stack, i18n.language), cat ? tabName(cat) : null);
  })();

  return (
    <div
      ref={root}
      // 盖在视口里所有覆盖层（工具栏、按钮、提示）上面：游戏打开界面时后面的画面整个压暗
      className="absolute inset-0 z-50 select-none"
      style={{ background: 'linear-gradient(to bottom, rgba(16,16,16,0.753), rgba(16,16,16,0.816))', cursor: 'default' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={() => setDragging(false)}
      onPointerLeave={() => setMouse(null)}
      onWheel={(e) => canScroll && useCreative.setState({ scroll: scrollByWheel(ui.scroll, e.deltaY < 0 ? 1 : -1, items.length) })}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="creative-inventory"
      data-tab={tab.key}
    >
      {TABS.filter((x) => x.key !== tab.key).map((x) => (
        <TabSprite key={x.key} tab={x} selected={false} left={left} top={top} u={u} />
      ))}
      <GuiImage src={bgTex} x={left} y={top} w={IMAGE_W} h={IMAGE_H} u={u} crop={{ sw: 256, sh: 256 }} testId="creative-background" />
      {canScroll && <GuiImage src={scroller} x={left + SCROLLER.x} y={top + scrollerY(ui.scroll)} w={12} h={15} u={u} testId="creative-scroller" />}
      <TabSprite tab={tab} selected left={left} top={top} u={u} />
      {tab.type === 'inventory' && <PlayerInInventory x0={left + 73} y0={top + 6} x1={left + 105} y1={top + 49} size={20} u={u} guiScale={scale} mouse={mouse} />}
      {tab.showTitle && <GameText text={tabName(tab.key)} x={left + 8} y={top + 6} u={u} color="#404040" shadow={false} testId="creative-title" />}
      {tab.type === 'search' && (
        <>
          <input
            ref={inputRef}
            value={ui.query}
            maxLength={50}
            onChange={(e) => useCreative.setState({ query: e.currentTarget.value, scroll: 0 })}
            aria-label={tabName('search')}
            className="absolute bg-transparent text-transparent caret-transparent outline-none"
            style={{ left: (left + 82) * u, top: (top + 6) * u, width: 80 * u, height: 9 * u }}
            data-testid="creative-search"
          />
          <GameText text={ui.query} x={left + 82} y={top + 6} u={u} />
        </>
      )}
      {hovered && <GuiImage src={hlBack} x={left + hovered.x - 4} y={top + hovered.y - 4} w={24} h={24} u={u} />}
      {(tab.type === 'inventory' ? [] : Array.from({ length: 45 }, (_, i) => i)).map((i) => {
        const item = creativeItem(items, ui.scroll, i);
        return item ? <ItemStackView key={`c${i}`} stack={withCount(item, 1)} x={left + 9 + (i % 9) * 18} y={top + 18 + Math.floor(i / 9) * 18} u={u} testId={`creative-item-${i}`} /> : null;
      })}
      {slotsOf(tab).map((sl) => {
        if (sl.kind !== 'player') return null;
        const stack = slots[sl.index];
        // 空的盔甲格、副手画游戏的空格图标
        if (!stack) return <EmptySlotIcon key={`p${sl.index}`} index={sl.index} x={left + sl.x} y={top + sl.y} u={u} />;
        return <ItemStackView key={`p${sl.index}`} stack={stack} x={left + sl.x} y={top + sl.y} u={u} testId={`creative-player-${sl.index}`} />;
      })}
      {hovered && <GuiImage src={hlFront} x={left + hovered.x - 4} y={top + hovered.y - 4} w={24} h={24} u={u} />}
      {ui.carried && mouse && <ItemStackView stack={ui.carried} x={mouse.x - 8} y={mouse.y - 8} u={u} testId="creative-carried" />}
      {tooltip && mouse && <Tooltip lines={tooltip} mx={mouse.x} my={mouse.y} guiW={guiW} guiH={guiH} u={u} />}
    </div>
  );
}
