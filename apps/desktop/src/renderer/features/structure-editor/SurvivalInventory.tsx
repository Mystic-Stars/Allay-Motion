// 第一人称的生存背包（生存模式下按 E 打开；用户 2026-12-08“有物品欄，背包，創造背包欄”）。
// 布局、画的顺序照游戏 26.1.2 代码（本机核对，InventoryScreen / InventoryMenu / AbstractContainerScreen / AbstractRecipeBookScreen）：
// - 界面 176 × 166 界面像素，居中（配方书关着时）；背景 gui/container/inventory（256 × 256 里取左上 176 × 166）；
// - 合成结果 (154, 28)，2 × 2 合成格 (98 + 18c, 18 + 18r)，盔甲 (8, 8 + 18i)（头、胸、腿、脚），副手 (77, 62)，
//   背包 (8 + 18c, 84 + 18r)，快捷栏 (8 + 18c, 142)；
// - 标题“合成”在 (97, 6)，#404040 不带投影；没有“物品栏”字样；
// - 配方书按钮 20 × 18，在 (界面左边 + 104, 屏幕高 / 2 − 22)，贴图 recipe_book/button（悬停 button_highlighted）；
// - 玩家模型在 (26, 8)–(75, 78) 的框里，大小 30，跟着鼠标转（画在背景之后、格子之前）。
// 点击规则见 container.ts，配方见 recipes.ts。和游戏不一样的地方：配方书打不开（按钮只画）；拖动均分、双击收集没做。
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { fallbackName, useGameLang } from './item-names';
import { tooltipLines } from './item-tooltip';
import { clickOutside, clickSlot, closeScreen, craftOutput, quickMove, swapWith, type Addr, type ScreenState } from './container';
import { Tooltip } from './CreativeInventory';
import { EmptySlotIcon, GameText, GuiImage, ItemStackView, PlayerInInventory, useGuiSprite } from './gui';
import { guiLayout } from './gui-scale';
import { CRAFT_START, OFFHAND, useInventory, type Stack } from './inventory';
import { loadRecipes, useRecipes } from './recipes';

export const IMAGE_W = 176;
export const IMAGE_H = 166;

/** 一格在界面里的位置（相对界面左上角） */
export interface SurvivalSlot {
  addr: Addr;
  x: number;
  y: number;
}

/** 生存背包的全部格（游戏 InventoryMenu 的顺序：结果、合成、盔甲、背包、快捷栏、副手） */
export function survivalSlots(): SurvivalSlot[] {
  const out: SurvivalSlot[] = [{ addr: 'result', x: 154, y: 28 }];
  for (let i = 0; i < 4; i++) out.push({ addr: CRAFT_START + i, x: 98 + (i % 2) * 18, y: 18 + Math.floor(i / 2) * 18 });
  for (let i = 0; i < 4; i++) out.push({ addr: 39 - i, x: 8, y: 8 + i * 18 });
  for (let i = 9; i < 36; i++) out.push({ addr: i, x: 8 + ((i - 9) % 9) * 18, y: 84 + Math.floor((i - 9) / 9) * 18 });
  for (let i = 0; i < 9; i++) out.push({ addr: i, x: 8 + i * 18, y: 142 });
  out.push({ addr: OFFHAND, x: 77, y: 62 });
  return out;
}

/** 鼠标下的格（判断范围 [x − 1, x + 17)，和游戏的 isHovering 一样） */
export function survivalSlotAt(mx: number, my: number): SurvivalSlot | null {
  return survivalSlots().find((s) => mx >= s.x - 1 && mx < s.x + 17 && my >= s.y - 1 && my < s.y + 17) ?? null;
}

/** 配方书按钮（相对屏幕左上角，界面像素） */
export function recipeButton(left: number, guiH: number): { x: number; y: number; w: number; h: number } {
  return { x: left + 104, y: Math.trunc(guiH / 2) - 22, w: 20, h: 18 };
}

export const useSurvival = create<{ open: boolean; carried: Stack | null }>(() => ({ open: false, carried: null }));

export function openSurvival(): void {
  void loadRecipes();
  useSurvival.setState({ open: true });
}

/** 关上：合成格里的和手上的放回背包，重新锁定鼠标 */
export function closeSurvival(): void {
  const st = useSurvival.getState();
  if (!st.open) return;
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="structure-editor-viewport"] canvas');
  void canvas?.requestPointerLock?.();
  const inv = useInventory.getState();
  const r = closeScreen({ inv: { slots: inv.slots, selected: inv.selected }, carried: st.carried });
  useInventory.setState({ slots: r.inv.slots });
  useSurvival.setState({ open: false, carried: null });
}

/** 生存背包。size 是视口的 CSS 尺寸 */
export function SurvivalInventory({ size }: { size: { width: number; height: number } }) {
  const { t, i18n } = useTranslation();
  const ui = useSurvival();
  const slots = useInventory((s) => s.slots);
  const selected = useInventory((s) => s.selected);
  const recipes = useRecipes((s) => s.recipes);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const dpr = window.devicePixelRatio || 1;
  const { scale, u, width: guiW, height: guiH } = guiLayout(size.width, size.height, dpr);
  const left = Math.floor((guiW - IMAGE_W) / 2);
  const top = Math.floor((guiH - IMAGE_H) / 2);
  const bg = useGuiSprite('minecraft:gui/container/inventory');
  const hlBack = useGuiSprite('minecraft:gui/sprites/container/slot_highlight_back');
  const hlFront = useGuiSprite('minecraft:gui/sprites/container/slot_highlight_front');
  const btn = recipeButton(left, guiH);
  const overButton = !!mouse && mouse.x >= btn.x && mouse.x < btn.x + btn.w && mouse.y >= btn.y && mouse.y < btn.y + btn.h;
  const btnSprite = useGuiSprite(`minecraft:gui/sprites/recipe_book/${overButton ? 'button_highlighted' : 'button'}`);
  const hovered = mouse ? survivalSlotAt(mouse.x - left, mouse.y - top) : null;
  const inv = { slots, selected };
  const result = craftOutput(inv, recipes);

  const screen = (): ScreenState => {
    const s = useInventory.getState();
    return { inv: { slots: s.slots, selected: s.selected }, carried: useSurvival.getState().carried };
  };
  const setScreen = (r: ScreenState) => {
    useInventory.setState({ slots: r.inv.slots });
    useSurvival.setState({ carried: r.carried });
  };
  const toGui = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / u, y: (e.clientY - r.top) / u };
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const m = toGui(e);
    const rx = m.x - left;
    const ry = m.y - top;
    if (m.x >= btn.x && m.x < btn.x + btn.w && m.y >= btn.y && m.y < btn.y + btn.h) return;
    const s = survivalSlotAt(rx, ry);
    const button = e.button === 2 ? 1 : 0;
    if (!s) {
      const outside = rx < 0 || ry < 0 || rx >= IMAGE_W || ry >= IMAGE_H;
      if (outside && e.button !== 1) setScreen(clickOutside(screen(), button));
      return;
    }
    if (e.button === 1) return; // 中键复制只在创造模式
    setScreen(e.shiftKey ? quickMove(screen(), s.addr, useRecipes.getState().recipes) : clickSlot(screen(), s.addr, button, useRecipes.getState().recipes));
  };

  // 键盘：E、Esc 关；悬停时数字键和快捷栏交换，F 和副手交换
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'KeyE') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeSurvival();
        return;
      }
      const key = /^Digit[1-9]$/.test(e.code) ? Number(e.code.slice(5)) - 1 : e.code === 'KeyF' ? OFFHAND : null;
      if (key !== null && hovered) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setScreen(swapWith(screen(), hovered.addr, key, useRecipes.getState().recipes));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const lang = useGameLang();
  const stackAt = (a: Addr): Stack | null => (a === 'result' ? result : (slots[a] ?? null));
  const tooltip = (() => {
    if (!hovered || ui.carried) return null;
    const st = stackAt(hovered.addr);
    return st ? tooltipLines(st, lang, fallbackName(st, i18n.language)) : null;
  })();

  return (
    <div
      ref={root}
      // 盖在视口里所有覆盖层上面：游戏打开界面时后面的画面整个压暗
      className="absolute inset-0 z-50 select-none"
      style={{ background: 'linear-gradient(to bottom, rgba(16,16,16,0.753), rgba(16,16,16,0.816))', cursor: 'default' }}
      onPointerDown={onDown}
      onPointerMove={(e) => setMouse(toGui(e))}
      onPointerLeave={() => setMouse(null)}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="survival-inventory"
    >
      <GuiImage src={bg} x={left} y={top} w={IMAGE_W} h={IMAGE_H} u={u} crop={{ sw: 256, sh: 256 }} testId="survival-background" />
      <PlayerInInventory x0={left + 26} y0={top + 8} x1={left + 75} y1={top + 78} size={30} u={u} guiScale={scale} mouse={mouse} />
      <GameText text={t('structureEditor.survival.crafting')} x={left + 97} y={top + 6} u={u} color="#404040" shadow={false} testId="survival-title" />
      {hovered && <GuiImage src={hlBack} x={left + hovered.x - 4} y={top + hovered.y - 4} w={24} h={24} u={u} />}
      {survivalSlots().map((sl) => {
        const st = stackAt(sl.addr);
        const key = String(sl.addr);
        if (!st) return typeof sl.addr === 'number' ? <EmptySlotIcon key={key} index={sl.addr} x={left + sl.x} y={top + sl.y} u={u} /> : null;
        return <ItemStackView key={key} stack={st} x={left + sl.x} y={top + sl.y} u={u} testId={`survival-slot-${key}`} />;
      })}
      {hovered && <GuiImage src={hlFront} x={left + hovered.x - 4} y={top + hovered.y - 4} w={24} h={24} u={u} />}
      <GuiImage src={btnSprite} x={btn.x} y={btn.y} w={btn.w} h={btn.h} u={u} testId="survival-recipe-button" />
      {ui.carried && mouse && <ItemStackView stack={ui.carried} x={mouse.x - 8} y={mouse.y - 8} u={u} testId="survival-carried" />}
      {tooltip && mouse && <Tooltip lines={tooltip} mx={mouse.x} my={mouse.y} guiW={guiW} guiH={guiH} u={u} />}
    </div>
  );
}
