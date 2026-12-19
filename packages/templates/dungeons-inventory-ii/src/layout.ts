// D026 二代背包。文档中的装备位数已知，分组、坐标与动作时间留待二代实机对照。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { readRarity, type Rarity } from '../../_lib/src/dungeons/rarity';
import type { Anchor } from '../../_lib/src/gui';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { progress, type Windows } from '../../_lib/src/timing';

export const SLOTS = [
  'helmet', 'chest', 'legs', 'boots',
  'melee', 'ranged', 'offhand', 'reserve',
  'artifact1', 'artifact2', 'artifact3', 'artifact4',
] as const;
export const TABS = ['all', 'armor', 'weapons', 'artifacts'] as const;
export const GRID = { x: 664, y: 236, columns: 4, rows: 4, pitch: 140, size: 122, capacity: 32 } as const;
export const VIEW = { width: GRID.columns * GRID.pitch, height: GRID.rows * GRID.pitch };
type Slot = (typeof SLOTS)[number];

export interface Gear {
  id: string;
  power: number;
  rarity: Rarity;
  gilded: boolean;
  slot: Slot;
  name: string;
  trait: string;
}

function slotFor(id: string): Slot {
  if (id.endsWith('_helmet')) return 'helmet';
  if (id.endsWith('_chestplate') || id.endsWith(':elytra')) return 'chest';
  if (id.endsWith('_leggings')) return 'legs';
  if (id.endsWith('_boots')) return 'boots';
  if (/(?:_sword|_axe|_pickaxe|:mace|:trident)$/.test(id)) return 'melee';
  if (/(?:bow|arrow)$/.test(id)) return 'ranged';
  if (id.endsWith(':shield')) return 'offhand';
  return 'artifact1';
}

const limit = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));
const short = (value: string) => [...value.trim()].slice(0, 48).join('');

export function parseGear(line: string): Gear | null {
  const [raw = '', power, style = '', target, name = '', ...trait] = line.split(/[,，]/).map((v) => v.trim());
  if (!raw || raw === '-') return null;
  const id = raw.includes(':') ? raw : 'minecraft:' + raw;
  if (id.length > 256 || !/^(?!asset:|file:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return null;
  const path = id.slice(id.indexOf(':') + 1);
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  return {
    id, power: Number.isFinite(Number(power)) ? limit(Number(power), 9999) : 0,
    rarity: readRarity(style.replace(/\+$/, '')), gilded: style.endsWith('+'),
    slot: SLOTS.find((s) => s === target) ?? slotFor(id),
    name: short(name || path.replace(/_/g, ' ')), trait: short(trait.join(',')),
  };
}

export function equipmentPlan(params: Readonly<ParamValues>) {
  const tab = TABS.find((key) => key === params.tab) ?? 'all';
  const inventory = str(params.grid, '').split('\n', GRID.capacity).map(parseGear);
  const group = TABS.indexOf(tab) - 1;
  const filtered = group < 0 ? inventory : inventory.filter((g) => g && Math.floor(SLOTS.indexOf(g.slot) / 4) === group);
  const capacity = Math.max(GRID.rows * GRID.columns, filtered.length);
  const rows = Math.ceil(capacity / GRID.columns);
  const grid = Array.from({ length: rows * GRID.columns }, (_, i) => filtered[i] ?? null);
  const source = limit(num(params.move, 7) - 1, GRID.capacity - 1);
  const item = grid[source] ?? null;
  const override = bool(params.replaceItem, false) ? parseGear(str(params.item, '')) : null;
  const chosen = item && override ? {
    ...item, id: override.id, name: short(str(params.name, '')) || override.name,
    slot: override.slot, trait: short(str(params.trait, '')),
  } : item;
  if (chosen) grid[source] = chosen;
  const lines = str(params.equipped, '').split('\n', SLOTS.length);
  const equipment = SLOTS.map((_, i) => parseGear(lines[i] ?? ''));
  const target = SLOTS.find((slot) => slot === params.target) ?? chosen?.slot ?? 'chest';
  const destination = SLOTS.indexOf(target);
  const previous = equipment[destination] ?? null;
  const before = limit(num(params.powerFrom, 52), 9999);
  const after = chosen ? limit(num(params.powerTo, 58), 9999) : before;
  // 目标在首屏以下时把它滚入视口，尽量在下面再留一行。
  const row = Math.floor(source / GRID.columns);
  const scrollRows = chosen && row >= GRID.rows ? Math.min(rows - GRID.rows, row - GRID.rows + 2) : 0;
  return { tab, source, destination, grid, equipment, rows, scrollRows, chosen, previous, before, after };
}

export type EquipmentPlan = ReturnType<typeof equipmentPlan>;
export interface Cell { x: number; y: number; size: number }

export function gridCell(i: number): Cell {
  return {
    x: GRID.pitch * (i % GRID.columns + 0.5),
    y: GRID.pitch * (Math.floor(i / GRID.columns) + 0.5),
    size: GRID.size,
  };
}

export function gearCell(i: number): Cell {
  return { x: 109 + 140 * (i % 4), y: 258 + 222 * Math.floor(i / 4), size: 124 };
}

export function inventoryLayout(stage: Pick<StageInfo, 'width' | 'height'>, anchor: Anchor, scale: number, margin: number) {
  const aspect = stage.width / stage.height;
  const tall = aspect < 0.8;
  const wide = aspect > 1.27;
  const width = wide ? 1920 : 1296;
  const height = wide ? 1080 : tall ? 2220 : 1504;
  const block = refBlock(stage, width, height, { anchor, margin, scale });
  // 同一张详情卡在横屏居右、方屏改为图文左右排列、竖屏独占下半屏。
  const card = wide ? { x: 1296, y: 32, w: 600, h: 1016 }
    : { x: 24, y: 1080, w: 1248, h: height - 1112 };
  const art = wide ? { x: 1596, y: 393, size: 292 }
    : tall ? { x: 648, y: 1458, size: 310 }
    : { x: 242, y: 1286, size: 234 };
  const info = wide || tall
    ? { x: art.x, titleY: card.y + 82, compareY: card.y + card.h - 256, width: tall ? 846 : 502 }
    : { x: 843, titleY: card.y + 52, compareY: card.y + 201, width: 738 };
  const diameter = Math.min(art.size * 1.32, Math.min(card.h, card.w) * 0.81);
  // 竖屏的卡片本身也偏宽，只有方屏使用左图右文。
  const traitY = !wide && !tall ? info.titleY + 99 : info.compareY - 105;
  return { block, card, art, diameter, info, traitY };
}

export type InventoryLayout = ReturnType<typeof inventoryLayout>;
export const BEATS = { scroll: 0.15, hover: 0.25, grab: 0.3, lift: 0.4, equip: 0.6, settle: 0.75, count: 0.9 } as const;
const smooth = (u: number) => u * u * (3 - 2 * u);
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const beatTime = (win: Windows, beat: number) => mix(win.in.end, win.out.start, beat);

export function inventoryFrame(t: number, win: Windows, plan: EquipmentPlan) {
  const phase = (start: number, end: number) => progress(t, { start: beatTime(win, start), end: beatTime(win, end) });
  const active = !!plan.chosen;
  const scroll = GRID.pitch * plan.scrollRows * smooth(phase(0, BEATS.scroll));
  const cell = gridCell(plan.source);
  const source = { x: GRID.x + cell.x, y: GRID.y + cell.y - scroll, size: cell.size };
  const target = gearCell(plan.destination);
  const grabbed = active && t >= beatTime(win, BEATS.grab);
  const equipped = active && t >= beatTime(win, BEATS.equip);
  const focus = active ? smooth(phase(plan.scrollRows ? BEATS.scroll : 0.04, BEATS.hover)) : 0;
  const lift = smooth(phase(BEATS.grab, BEATS.lift));
  const fly = smooth(phase(BEATS.lift, BEATS.equip));
  const land = phase(BEATS.equip, BEATS.settle);
  const bounce = equipped ? Math.sin(Math.PI * land) * (1 - land) : 0;
  const release = smooth(land);
  const flash = equipped ? (1 - land) ** 3 : 0;
  const count = phase(BEATS.equip, BEATS.count);
  const power = mix(plan.before, plan.after, 1 - (1 - count) ** 2);
  const held = {
    x: mix(source.x, target.x, fly),
    y: mix(source.y, target.y, fly) - 92 * 4 * fly * (1 - fly),
    size: mix(source.size, target.size, fly) * (1 + 0.29 * lift * (1 - fly)),
  };
  const press = Math.sin(Math.PI * phase(BEATS.hover, BEATS.lift));
  return {
    scroll, source, target, held, equipped, dragging: grabbed && !equipped,
    focus, highlight: active ? smooth(phase(BEATS.lift, 0.56)) : 0,
    flash, bounce, power,
    pulse: plan.before === plan.after ? 0 : Math.sin(Math.PI * count) * (1 - count),
    pointer: {
      x: mix(1082, held.x + 16, focus) + 55 * release,
      y: mix(185, held.y + 20, focus) + 52 * release,
      scale: 1.15 - 0.2 * press - 0.17 * flash,
    },
  };
}

export type InventoryFrame = ReturnType<typeof inventoryFrame>;
