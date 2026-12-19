// 格框和战力角标各合成一批。物品始终由公开的 GUI 视图绘制，拖动时移动原来的那个对象。
import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import type { Gui, Quads } from '../../_lib/src/gui-kit';
import { SLOT_PARTS, slotStyle } from '../../_lib/src/dungeons/item-slot';
import { RARITIES, rarityColors } from '../../_lib/src/dungeons/rarity';
import type { Cell, Gear, InventoryFrame, InventoryLayout, Loadout } from './layout';

type Icons = ReadonlyMap<string, ItemHandle | null>;
const TILE = 128;
const variants = 2 + RARITIES.length * 2;
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

// 第一格为空槽，第二格是缺图时的空心菱形，后面是三种稀有度和对应的镀金底。
// 顶面窄亮边、内壁投影和底部暗边随框一起缩放。边缘重复一个像素，避免线性采样串色。
function makeFrames(ctx: SetupContext) {
  const { THREE } = ctx;
  const stride = TILE + 2;
  const data = new Uint8Array(stride * stride * variants * 4);
  for (let index = 0; index < variants; index++) {
    const style = slotStyle(RARITIES[(index - 2) % 3] ?? 'common', index >= 5);
    const frame = rgb(index === 0 ? '#3a3339' : style.frame);
    const top = rgb(index === 0 ? '#1b181d' : style.fillTop);
    const bottom = rgb(index === 0 ? '#100e12' : style.fillBottom);
    const border = index === 0 ? 2 : Math.round(TILE * SLOT_PARTS.border);
    for (let row = 0; row < stride; row++) {
      const y = Math.min(TILE - 1, Math.max(0, row - 1));
      for (let col = 0; col < stride; col++) {
        const x = Math.min(TILE - 1, Math.max(0, col - 1));
        const u = Math.abs(x + 0.5 - TILE / 2);
        const v = Math.abs(y + 0.5 - TILE / 2);
        const offset = ((stride - 1 - row) * variants * stride + index * stride + col) * 4;
        if (index === 1) {
          const d = u + v;
          const ink = Math.abs(d - 42) < 3 || d < 10;
          data.set([255, 255, 255, ink ? 190 : 0], offset);
          continue;
        }
        const edge = TILE / 2 - Math.max(u, v) - 0.5;
        const diagonal = index === 0 && edge > 7 && Math.abs(u - v) < 1.1;
        const bevel = y < 2 ? 1.23 : y > TILE - 3 ? 0.65 : 1;
        const shade = edge < border + 3 ? 0.58 : 1;
        for (let c = 0; c < 3; c++) {
          const base = top[c]! + (bottom[c]! - top[c]!) * y / TILE;
          const value = edge < border ? frame[c]! * bevel : base * shade + (diagonal ? 18 : 0);
          data[offset + c] = Math.min(255, Math.round(value));
        }
        data[offset + 3] = 255;
      }
    }
  }
  const texture = new THREE.DataTexture(data, stride * variants, stride, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function tile(q: Quads, i: number, cell: Cell, variant: number) {
  const inset = 1 / (TILE + 2);
  q.rect(i, cell.x - cell.size / 2, cell.y - cell.size / 2, cell.size, cell.size);
  q.uv(i, (variant + inset) / variants, inset, (variant + 1 - inset) / variants, 1 - inset);
}

function numberBatch(ctx: SetupContext, gui: Gui, font: FontStyle, count: number) {
  const { THREE } = ctx;
  const digits = Array.from('0123456789', (text) => ctx.text.rasterize({ text, font, size: 2, cells: 2 }));
  const w = Math.max(1, ...digits.map((d) => d.width)) + 2;
  const h = Math.max(1, ...digits.map((d) => d.height)) + 2;
  const data = new Uint8Array(w * h * 10 * 4);
  digits.forEach((digit, n) => {
    for (let y = 0; y < digit.height; y++) {
      for (let x = 0; x < digit.width; x++) {
        if (!digit.data[y * digit.width + x]) continue;
        data.set([255, 255, 255, 255], ((h - 2 - y) * 10 * w + n * w + x + 1) * 4);
      }
    }
  });
  const map = new THREE.DataTexture(data, 10 * w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.needsUpdate = true;
  const q = gui.quads(count * 4, map, 190);
  function draw(index: number, cell: Cell, entry: Gear | null) {
    const text = entry ? String(entry.power) : '';
    const unit = Math.min(cell.size * SLOT_PARTS.powerSize / 2, cell.size * 0.17 / w, cell.size * 0.19 / h);
    const right = cell.x + cell.size * (0.5 - SLOT_PARTS.powerInset);
    const bottom = cell.y + cell.size * (0.5 - SLOT_PARTS.powerInset);
    for (let j = 0; j < 4; j++) {
      const pos = index * 4 + j;
      if (j >= text.length) {
        q.hide(pos);
        q.uv(pos, 0, 0, 0, 0);
        q.color(pos, '#ffffff', 0);
        continue;
      }
      const n = Number(text[j]);
      q.rect(pos, right - (text.length - j) * w * unit, bottom - h * unit, w * unit, h * unit);
      q.uv(pos, n / 10, 0, (n + 1) / 10, 1);
      q.color(pos, entry?.gilded ? '#292019' : '#ffffff');
    }
  }
  return { draw, commit: q.commit, dispose() { q.dispose(); map.dispose(); } };
}

function outline(q: Quads, start: number, cell: Cell, color: string, alpha: number) {
  const d = cell.size * SLOT_PARTS.select;
  const left = cell.x - cell.size / 2;
  const top = cell.y - cell.size / 2;
  q.rect(start, left - d, top - d, cell.size + 2 * d, d);
  q.rect(start + 1, left - d, top + cell.size, cell.size + 2 * d, d);
  q.rect(start + 2, left - d, top, d, cell.size);
  q.rect(start + 3, left + cell.size, top, d, cell.size);
  for (let i = start; i < start + 4; i++) q.color(i, color, alpha);
}

export function createSlots(ctx: SetupContext, gui: Gui, layout: InventoryLayout, state: Loadout, icons: Icons, font: FontStyle) {
  const cells = [...layout.grid, ...layout.equipment];
  const entries = [...state.grid, ...state.equipped];
  const src = state.source;
  const dest = state.grid.length + state.destination;
  const origin = cells[src]!;
  const target = cells[dest]!;
  const texture = makeFrames(ctx);
  const frames = gui.quads(cells.length, texture, 0);
  const missing = gui.quads(cells.length, texture, 100);
  const badge = numberBatch(ctx, gui, font, cells.length);
  const focus = gui.quads(9, null, 200);
  const accent = state.chosen ? rarityColors(state.chosen.rarity, state.chosen.gilded).glow : '#ffffff';

  const pictures = entries.map((entry) => {
    const icon = entry && icons.get(entry.id)?.single({ view: 'gui' });
    if (icon) gui.root.add(icon);
    return icon;
  });

  function putIcon(i: number, cell: Cell, floating = false) {
    const item = entries[i];
    const icon = pictures[i];
    const size = cell.size * SLOT_PARTS.icon;
    if (icon) {
      icon.position.set(cell.x * gui.unit, -cell.y * gui.unit, floating ? 320 : 100);
      icon.scale.setScalar(size * gui.unit);
    } else if (item) {
      tile(missing, i, { ...cell, size }, 1);
      missing.color(i, item.gilded ? '#372514' : rarityColors(item.rarity, false).color, 0.75);
    }
  }
  function putFrame(i: number, entry: Gear | null) {
    const variant = entry ? 2 + RARITIES.indexOf(entry.rarity) + (entry.gilded ? 3 : 0) : 0;
    tile(frames, i, cells[i]!, variant);
    badge.draw(i, cells[i]!, entry);
  }
  cells.forEach((cell, i) => {
    putFrame(i, entries[i]!);
    putIcon(i, cell);
  });
  frames.commit();
  badge.commit();
  missing.commit();
  return {
    update(frame: InventoryFrame) {
      if (!state.chosen) return;
      // 图标、边框、角标同一时刻交接。旧物品回到来源格，拖动途中来源格暂空。
      const previous = entries[dest]!;
      putFrame(src, frame.landed ? previous : frame.dragging ? null : state.chosen);
      putFrame(dest, frame.landed ? state.chosen : previous);
      putIcon(src, frame.held, frame.dragging);
      putIcon(dest, frame.landed ? origin : target);
      frames.commit();
      missing.commit();
      badge.commit();
      outline(focus, 0, origin, '#ffffff', frame.picked ? 0 : frame.focus);
      outline(focus, 4, target, frame.landed ? '#ffffff' : accent, frame.destinationFocus);
      focus.rect(8, target.x - target.size / 2, target.y - target.size / 2, target.size, target.size);
      focus.color(8, '#fffbe9', 0.88 * frame.flash);
      focus.commit();
    },
    dispose() {
      for (const q of [frames, missing, badge, focus]) q.dispose();
      texture.dispose();
    },
  };
}
