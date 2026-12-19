// 框、空槽、缺图符号共用程序生成的图集。物品始终使用公开的物品对象。
import type { ItemHandle, SetupContext } from '@allay/template-sdk';
import { SLOT_PARTS, slotStyle } from '../../_lib/src/dungeons/item-slot';
import { RARITIES, rarityColors } from '../../_lib/src/dungeons/rarity';
import { createGui, type Gui, type Quads } from '../../_lib/src/gui-kit';
import { gearCell, GRID, gridCell, VIEW, type Cell, type EquipmentPlan, type Gear, type InventoryFrame } from './layout';
import type { Numbers } from './numbers';

type Icons = ReadonlyMap<string, ItemHandle | null>;
const TILE = 96;
const STRIDE = TILE + 2;
const COUNT = 2 + RARITIES.length * 2;
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

function slotAtlas(ctx: SetupContext) {
  const { THREE } = ctx;
  const data = new Uint8Array(STRIDE * STRIDE * COUNT * 4);
  for (let tile = 0; tile < COUNT; tile++) {
    const style = slotStyle(RARITIES[(tile - 2) % 3] ?? 'common', tile >= 5);
    const edge = rgb(tile === 0 ? '#463e49' : style.frame);
    const top = rgb(tile === 0 ? '#1b1920' : style.fillTop);
    const bottom = rgb(tile === 0 ? '#100e13' : style.fillBottom);
    const border = tile === 0 ? 2 : Math.round(TILE * SLOT_PARTS.border);
    for (let row = 0; row < STRIDE; row++) {
      const y = Math.min(TILE - 1, Math.max(0, row - 1));
      for (let col = 0; col < STRIDE; col++) {
        const x = Math.min(TILE - 1, Math.max(0, col - 1));
        const offset = 4 * ((STRIDE - 1 - row) * COUNT * STRIDE + tile * STRIDE + col);
        const u = Math.min(x, TILE - 1 - x);
        const v = Math.min(y, TILE - 1 - y);
        const d = Math.min(u, v);
        if (tile === 1) {
          // 缺图有空心菱形，和真正的空槽（两条交叉细线）分开。
          const radius = TILE - 1 - u - v;
          data.fill(255, offset, offset + 3);
          data[offset + 3] = Math.abs(radius - 32) <= 3 || radius < 9 ? 230 : 0;
          continue;
        }
        const cross = !tile && d > 7 && Math.abs(u - v) < 1;
        const corner = tile > 0 && Math.max(u, v) < 14 && d === border + 2;
        const bevel = y === 0 ? 1.42 : y >= TILE - 2 ? 0.56 : x === 0 ? 1.12 : 1;
        const inset = d < border + 3 ? 0.6 : 1;
        for (let channel = 0; channel < 3; channel++) {
          const base = top[channel]! + (bottom[channel]! - top[channel]!) * y / (TILE - 1);
          const fill = base * inset + (cross ? 21 : 0);
          const color = d < border || corner ? edge[channel]! * bevel : fill;
          data[offset + channel] = Math.min(255, Math.round(color));
        }
        data[offset + 3] = 255;
      }
    }
  }
  const atlas = new THREE.DataTexture(data, STRIDE * COUNT, STRIDE, THREE.RGBAFormat);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = atlas.minFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

function square(q: Quads, i: number, cell: Cell, tile: number) {
  const inset = 1 / STRIDE;
  q.rect(i, cell.x - cell.size / 2, cell.y - cell.size / 2, cell.size, cell.size);
  q.uv(i, (tile + inset) / COUNT, inset, (tile + 1 - inset) / COUNT, 1 - inset);
}

function rim(q: Quads, i: number, cell: Cell, color: string, opacity: number, gap = 0) {
  const side = cell.size + 2 * gap;
  const line = cell.size * SLOT_PARTS.select;
  const x = cell.x - side / 2;
  const y = cell.y - side / 2;
  q.rect(i, x - line, y - line, side + 2 * line, line);
  q.rect(i + 1, x - line, y + side, side + 2 * line, line);
  q.rect(i + 2, x - line, y, line, side);
  q.rect(i + 3, x + side, y, line, side);
  for (let j = 0; j < 4; j++) q.color(i + j, color, opacity);
}

export function createSlots(ctx: SetupContext, gui: Gui, plan: EquipmentPlan, icons: Icons, numbers: Numbers) {
  const { unit } = gui;
  const atlas = slotAtlas(ctx);
  // 仅背包视口做局部合成，滚动时同时裁掉格底、物品的侧壁、附魔光和角标。
  const viewport = ctx.compositions.create({ width: VIEW.width * unit, height: VIEW.height * unit });
  const list = createGui(ctx, unit);
  viewport.scene.add(list.root);
  gui.put(viewport.object, GRID.x + VIEW.width / 2, GRID.y + VIEW.height / 2, 22);

  function rack(parent: Gui, entries: (Gear | null)[], at: (i: number) => Cell, index: number, incoming: Gear | null) {
    const frames = parent.quads(entries.length, atlas, 10);
    const marks = parent.quads(entries.length, atlas, 95);
    marks.object.visible = [...entries, incoming].some((entry) => entry && !icons.get(entry.id));
    const power = parent.quads(entries.length * 4, numbers.map, 150);
    const positions = entries.map((_, i) => at(i));
    function iconFor(entry: Gear | null, cell: Cell) {
      const icon = entry && icons.get(entry.id)?.single({ view: 'gui' });
      if (icon) {
        parent.put(icon, cell.x, cell.y - 4, 95);
        icon.scale.setScalar(cell.size * unit * SLOT_PARTS.icon);
      }
      return icon;
    }
    const items = entries.map((entry, i) => iconFor(entry, positions[i]!));
    const replacement = positions[index] ? iconFor(incoming, positions[index]!) : null;

    function paint(i: number, gear: Gear | null) {
      const cell = positions[i]!;
      const tile = gear ? 2 + RARITIES.indexOf(gear.rarity) + (gear.gilded ? 3 : 0) : 0;
      square(frames, i, cell, tile);
      const ink = gear?.gilded ? '#322315' : '#ffffff';
      const height = cell.size * 0.18;
      const right = cell.x + cell.size * (0.5 - SLOT_PARTS.powerInset);
      const text = gear ? String(gear.power) : '';
      for (let j = 0; j < 4; j++) {
        const x = right - (j + 0.5) * height * numbers.aspect;
        numbers.digit(power, i * 4 + j, text.at(-j - 1) ?? '', x, cell.y + 0.335 * cell.size, height, ink);
      }
      square(marks, i, { ...cell, y: cell.y - 4, size: cell.size * SLOT_PARTS.icon }, 1);
      const missing = !!gear && !icons.get(gear.id);
      marks.color(i, ink, missing ? 0.78 : 0);
    }
    const batches = [frames, marks, power];
    entries.forEach((entry, i) => paint(i, entry));
    batches.forEach((batch) => batch.commit());
    return {
      update(f: InventoryFrame, isGrid: boolean) {
        const scroll = isGrid ? f.scroll : 0;
        items.forEach((icon, i) => {
          if (!icon) return;
          const y = positions[i]!.y - scroll;
          const inView = !isGrid || (y > -GRID.pitch / 2 && y < VIEW.height + GRID.pitch / 2);
          icon.visible = inView && (i !== index || !(f.equipped || (isGrid && f.dragging)));
        });
        if (replacement) {
          replacement.visible = f.equipped;
          replacement.scale.setScalar(positions[index]!.size * unit * SLOT_PARTS.icon * (1 + (isGrid ? 0.1 : 0.24) * f.bounce));
        }
        if (!plan.chosen) return;
        const held = isGrid && f.dragging;
        paint(index, f.equipped ? incoming : held ? null : entries[index]!);
        batches.forEach((batch) => batch.commit());
      },
      dispose() { batches.forEach((batch) => batch.dispose()); },
    };
  }

  const grid = rack(list, plan.grid, gridCell, plan.source, plan.chosen ? plan.previous : null);
  const equipped = rack(gui, plan.equipment, gearCell, plan.destination, plan.chosen);
  const held = plan.chosen && icons.get(plan.chosen.id)?.single({ view: 'gui' });
  if (held) gui.root.add(held);
  const placeholder = gui.quads(1, atlas, 300);
  const focus = gui.quads(13, null, 205);
  const accent = plan.chosen ? rarityColors(plan.chosen.rarity, plan.chosen.gilded).glow : '#ffffff';
  return {
    update(f: InventoryFrame) {
      list.root.position.set(-viewport.width / 2, viewport.height / 2 + f.scroll * unit, 0);
      grid.update(f, true);
      equipped.update(f, false);
      placeholder.object.visible = !held && f.dragging;
      if (!plan.chosen) return;
      const size = f.held.size * SLOT_PARTS.icon;
      if (held) {
        held.visible = f.dragging;
        held.position.set(f.held.x * unit, -(f.held.y - 4) * unit, 300);
        held.scale.setScalar(size * unit);
      } else {
        square(placeholder, 0, { ...f.held, y: f.held.y - 4, size }, 1);
        placeholder.color(0, '#ffffff', f.dragging ? 0.78 : 0);
        placeholder.commit();
      }
      rim(focus, 0, f.source, '#ffffff', f.equipped ? 0 : f.dragging ? 0.22 : f.focus);
      rim(focus, 4, f.target, f.equipped ? '#ffffff' : accent, f.highlight);
      rim(focus, 8, f.target, accent, f.flash, 6 + 18 * f.bounce);
      focus.rect(12, f.target.x - 62, f.target.y - 62, 124, 124);
      focus.color(12, '#fffad4', 0.77 * f.flash);
      focus.commit();
    },
    dispose() {
      grid.dispose();
      equipped.dispose();
      focus.dispose();
      placeholder.dispose();
      atlas.dispose();
    },
  };
}
