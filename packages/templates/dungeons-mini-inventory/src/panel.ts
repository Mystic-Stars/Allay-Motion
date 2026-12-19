import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { SLOT_PARTS, slotStyle } from '../../_lib/src/dungeons/item-slot';
import { rarityColors } from '../../_lib/src/dungeons/rarity';
import { bool, fontOf, rgbOf, str, type Gui } from '../../_lib/src/gui-kit';
import { controls } from './controls';
import { MENU, rowY, type Entry, type MenuFrame, type MenuLayout, type MenuPlan } from './layout';

const GOLD = '#f8d971';
const WHITE = '#fffdf6';

export function createMenu(ctx: SetupContext, gui: Gui, layout: MenuLayout, plan: MenuPlan, items: ReadonlyMap<string, ItemHandle | null>) {
  const { params } = ctx;
  const { block, footer } = layout;
  const { slots, from, to } = plan;
  const body = fontOf(params.bodyFont);
  const title = fontOf(params.titleFont);
  const showPad = bool(params.dpad, true);
  const color = rgbOf(params.focusColor, '#ffffff');
  const blank = str(params.emptyText, '');
  const surface = gui.quads(32 + slots.length * 12, null, -10);
  const focus = gui.quads(13, null, 146);
  const glow = glowTexture(ctx, 96, 0.12);
  const lighting = gui.quads(4, glow, 2);
  const control = controls(ctx, gui, plan, layout, showPad, color);
  let n = 0;
  function rect(x: number, y: number, w: number, h: number, tint: string, alpha = 1) {
    surface.rect(n, x, y, w, h);
    surface.color(n++, tint, alpha);
  }
  function label(raw: string, font: FontStyle, size: number, x: number, y: number, width: number, tint = WHITE) {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const line = ctx.text.create({ text, font, color: tint, size: size * gui.unit, align: 'left' });
    line.object.scale.setScalar(Math.min(1, width * gui.unit / Math.max(1, line.width), size * 10 * gui.unit / Math.max(1, line.height)));
    gui.put(line.object, x, y, 108);
    return line.object;
  }

  // 顶面高光、侧壁暗缝、双层投影。边缘留在合成内，弹出时连同投影一起移动。
  const h = block.height;
  rect(6, 13, 368, h - 17, '#08060b', 0.24);
  rect(10, 16, 360, h - 23, '#08060a', 0.67);
  rect(12, 10, 356, h - 26, '#0b0a10', 0.97);
  rect(14, 12, 352, h - 32, '#514a56');
  rect(17, 15, 346, h - 38, '#19161e');
  rect(18, 17, 344, 86, '#352e39');
  rect(18, 16, 344, 4, '#655969');
  rect(18, 102, 344, 3, '#08070b');
  rect(18, 105, 344, 2, '#63525a');
  for (const x of [15, 331]) {
    rect(x, 12, 34, 4, '#c8ab77');
    rect(x, h - 23, 34, 3, '#94724f');
  }
  label(str(params.title, ''), title, 3.65, 38, 61, showPad ? 225 : 304);
  lighting.rect(0, 30, 21, 308, 78);
  lighting.color(0, '#b28e94', 0.16);

  slots.forEach((entry, i) => {
    const center = rowY(i);
    const rarity = entry?.rarity ?? 'common';
    const style = slotStyle(rarity, entry?.gilded ?? false);
    const frame = entry ? style.frame : '#403944';
    const hasPower = entry?.power != null;
    const y = center - MENU.size / 2;
    const x = MENU.iconX - MENU.size / 2;
    rect(34, center - 43, 312, 86, '#08070c');
    rect(35, center - 42, 310, 83, entry ? '#28242d' : '#1c1921');
    rect(35, center - 42, 310, 2, '#48404d');
    rect(35, center + 38, 310, 3, '#15131a');
    rect(x, y, MENU.size, MENU.size, frame);
    rect(x, y, MENU.size, 2, '#ffffff', 0.23);
    rect(x, y + MENU.size - 3, MENU.size, 3, '#000000', 0.4);
    rect(x + 3, y + 3, 68, 68, style.fillBottom);
    rect(x + 3, y + 3, 68, 38, style.fillTop, 0.58);
    rect(x + 3, y + 3, 68, 2, '#08060d', 0.38);
    const tint = entry ? (rarity === 'common' ? WHITE : rarityColors(rarity, entry.gilded).glow) : '#93899c';
    label(entry?.name ?? blank, body, 2.83, 136, center - (hasPower ? 13 : 0), 158, tint);
    if (entry && hasPower) label(String(entry.power), title, 2.2, 161, center + 18, 126, '#efe0c6');
  });
  rect(18, footer - 54, 344, 104, '#100e14');
  rect(18, footer - 55, 344, 2, '#72616a');
  rect(42, footer - 39, 78, 78, '#574c41');
  rect(45, footer - 36, 72, 72, '#242028');
  label(str(params.equippedLabel, ''), body, 2.45, 135, footer - 19, 192, GOLD);
  const oldName = label(slots[from]?.name ?? blank, title, 2.85, 135, footer + 15, 195);
  const newName = label(slots[to]?.name ?? blank, title, 2.85, 135, footer + 15, 195);
  surface.commit();

  // 列表与当前装备各有自己的图标。确认时只把目标行的那一个拿到前景，沿弧线落入下方装备位。
  function icon(entry: Entry | null, index: number) {
    const node = entry && items.get(entry.id)?.single({ view: 'gui' });
    if (node) gui.root.add(node);
    return (x: number, y: number, size: number, visible: boolean, held = false) => {
      const side = size * SLOT_PARTS.icon;
      if (node) {
        node.visible = visible;
        node.position.set(x * gui.unit, -y * gui.unit, held ? 294 : 74);
        node.scale.setScalar(side * gui.unit);
      } else {
        control.missing(index, !entry, x, y, side, visible);
      }
    };
  }
  const rows = slots.map(icon);
  const old = icon(slots[from] ?? null, slots.length);
  const next = icon(slots[to] ?? null, slots.length + 1);

  function outline(i: number, x: number, y: number, w: number, h: number, d: number, tint: string, alpha = 1) {
    focus.rect(i, x, y, w, d);
    focus.rect(i + 1, x, y + h - d, w, d);
    focus.rect(i + 2, x, y + d, d, h - 2 * d);
    focus.rect(i + 3, x + w - d, y + d, d, h - 2 * d);
    for (let j = 0; j < 4; j++) focus.color(i + j, tint, alpha);
  }

  return {
    update(f: MenuFrame) {
      rows.forEach((draw, i) => {
        if (f.flying && i === to) {
          draw(f.held.x, f.held.y, f.held.size, true, true);
          return;
        }
        const scale = i === to ? 1 - 0.13 * f.press + 0.12 * f.pop : 1;
        draw(MENU.iconX, rowY(i), MENU.size * scale, true);
      });
      old(MENU.iconX, footer, MENU.size * f.oldScale, !f.swapped);
      next(MENU.iconX, footer, MENU.size * (1 + 0.29 * f.pop), f.swapped);
      if (oldName) oldName.visible = !f.swapped;
      if (newName) newName.visible = f.swapped;
      const height = 94 + 8 * f.tap - 7 * f.press;
      const y = f.selectedY - height / 2;
      outline(0, 29, y, 322, height, 4, color);
      outline(4, 41, footer - 40, 80, 80, 3, '#83ffc0', f.swapped ? 0.85 : 0);
      focus.rect(8, 35, y + 4, 310, height - 8);
      focus.color(8, color, 0.055 + 0.15 * f.press);
      focus.rect(9, 44, footer - 37, 74, 74);
      focus.color(9, '#fffcdd', 0.83 * f.flash);
      focus.rect(10, 30, rowY(f.active) - 34, 4, 68);
      focus.color(10, '#62ec9c', slots[f.active] && f.active !== f.index ? 1 : 0);
      focus.rect(11, 31, y, 30, 4);
      focus.rect(12, 319, y + height - 4, 30, 4);
      focus.color(11, GOLD, f.flash);
      focus.color(12, GOLD, f.flash);
      focus.commit();
      lighting.rect(1, 20, f.selectedY - 57, 340, 114);
      lighting.color(1, color, 0.085);
      lighting.rect(2, 18, footer - 55, 344, 104);
      lighting.color(2, '#65e9a0', 0.37 * f.flash);
      lighting.rect(3, 266, 24, 88, 76);
      lighting.color(3, '#ffda70', showPad ? f.tap * 0.42 : 0);
      lighting.commit();
      control.update(f);
    },
    dispose() {
      surface.dispose();
      focus.dispose();
      control.dispose();
      lighting.dispose();
      glow.dispose();
    },
  };
}
