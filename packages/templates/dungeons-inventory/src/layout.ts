// D016 一代背包。格子用从零起算的数组下标，清单给用户显示的编号从 1 开始。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { readRarity, type Rarity } from '../../_lib/src/dungeons/rarity';
import { countAt } from '../../_lib/src/digit-slots';
import { progress, type Windows } from '../../_lib/src/timing';
import type { Anchor } from '../../_lib/src/gui';

export const TABS = ['all', 'melee', 'armor', 'ranged', 'artifact'] as const;
type Kind = Exclude<(typeof TABS)[number], 'all'>;
export interface Gear {
  id: string;
  power: number;
  rarity: Rarity;
  gilded: boolean;
  kind: Kind;
  name: string;
}
export interface Point { x: number; y: number }
export interface Cell extends Point { size: number }

const destinations = ['melee', 'armor', 'ranged', 'artifact1', 'artifact2', 'artifact3'];
const cap = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)));
const clean = (s: string) => [...s.trim()].slice(0, 40).join('');

function kindOf(id: string, category: string): Kind {
  if (category === 'melee' || category === 'armor' || category === 'ranged' || category === 'artifact') return category;
  if (/(?:_sword|_axe|_pickaxe|_hoe|:mace|:trident)$/.test(id)) return 'melee';
  if (/(?:_chestplate|_helmet|_leggings|_boots|:elytra)$/.test(id)) return 'armor';
  if (/(?:bow|arrow)$/.test(id)) return 'ranged';
  return 'artifact';
}

// 空行也占位。先限制行数和路径，避免把多行文本里的任意字符串送到资源栈。
export function parseGear(line: string): Gear | null {
  const [raw = '', power = '', style = '', category = '', ...name] = line.split(/[,，]/).map((s) => s.trim());
  if (!raw || raw === '-') return null;
  const id = raw.includes(':') ? raw : 'minecraft:' + raw;
  if (id.length > 256 || !/^(?!file:|asset:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return null;
  if (id.slice(id.indexOf(':') + 1).split('/').some((s) => !s || s === '.' || s === '..')) return null;
  return {
    id,
    power: Number.isFinite(Number(power)) ? cap(Number(power), 9999) : 0,
    rarity: readRarity(style.replace(/\+$/, '')),
    gilded: style.endsWith('+'),
    kind: kindOf(id, category),
    name: clean(name.join(',')),
  };
}

export function loadout(params: Readonly<ParamValues>) {
  const tab = TABS.find((t) => t === params.tab) ?? 'all';
  const rows = str(params.grid, '').split('\n', 30).map(parseGear);
  const filtered = tab === 'all' ? rows : rows.filter((g) => g?.kind === tab);
  const grid = Array.from({ length: 30 }, (_, i) => filtered[i] ?? null);
  const slots = str(params.equipped, '').split('\n', 6);
  const equipped = Array.from({ length: 6 }, (_, i) => parseGear(slots[i] ?? ''));
  const source = cap(num(params.move, 1) - 1, 29);
  const entry = grid[source];
  const chosen = entry ? {
    ...entry,
    id: bool(params.replaceItem, false) ? str(params.item, entry.id) : entry.id,
    name: clean(str(params.name, '')) || entry.name,
    rarity: readRarity(params.rarity),
    gilded: bool(params.gilded, false),
  } : null;
  grid[source] = chosen;
  const target = destinations.indexOf(str(params.target, 'auto'));
  const auto = chosen?.kind === 'artifact' ? 'artifact1' : chosen?.kind ?? 'melee';
  const destination = target < 0 ? destinations.indexOf(auto) : target;
  return {
    grid, equipped, tab, source, destination, chosen,
    before: cap(num(params.powerFrom, 24), 9999),
    after: cap(num(params.powerTo, 28), 9999),
  };
}

export type Loadout = ReturnType<typeof loadout>;

// 横屏按共享详情面板的参考起点 (1300,80) 对齐。窄画幅把详情移到下一行，保留五列六行的读序。
export function inventoryLayout(stage: Pick<StageInfo, 'width' | 'height'>, anchor: Anchor, scale: number, margin: number) {
  const aspect = stage.width / stage.height;
  const stacked = aspect <= 1.25;
  const portrait = aspect < 0.8;
  const width = stacked ? 1280 : 1920;
  const height = portrait ? 2200 : stacked ? 1760 : 1080;
  const block = refBlock(stage, width, height, { anchor, scale, margin });
  const grid = Array.from({ length: 30 }, (_, i) => ({
    x: 680 + (i % 5) * 123, y: 263 + Math.floor(i / 5) * 123, size: 111,
  }));
  const equipment = Array.from({ length: 6 }, (_, i) => ({
    x: i < 3 ? 114 : 488, y: 303 + (i % 3) * 174, size: 136,
  }));
  const detail = portrait ? { x: 488, y: 1056, scale: 1.27 }
    : stacked ? { x: 648, y: 1008, scale: 0.84 }
    : { x: 1300, y: 80, scale: 1 };
  const art = portrait ? { x: 236, y: 1480, size: 350 }
    : stacked ? { x: 315, y: 1334, size: 380 }
    : { x: 1756, y: 226, size: 212 };
  return { block, grid, equipment, detail, art, stacked };
}

export type InventoryLayout = ReturnType<typeof inventoryLayout>;

// 以停留段为单位，短片也有完整的瞄准、按下、移交、回弹和读数结算。
export const MOVE = { aim: 0.06, hover: 0.21, pick: 0.27, lift: 0.34, land: 0.61, settle: 0.7, count: 0.84 } as const;
export const equipAt = (win: Windows) => win.in.end + (win.out.start - win.in.end) * MOVE.land;
const smooth = (x: number) => x * x * (3 - 2 * x);
const outCubic = (x: number) => 1 - (1 - x) ** 3;
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export function inventoryFrame(t: number, win: Windows, layout: InventoryLayout, state: Loadout) {
  const from = layout.grid[state.source]!;
  const to = layout.equipment[state.destination]!;
  const phase = (start: number, end: number) => progress(t, {
    start: win.in.end + start * (win.out.start - win.in.end),
    end: win.in.end + end * (win.out.start - win.in.end),
  });
  const active = state.chosen !== null;
  const picked = active && phase(MOVE.hover, MOVE.pick) === 1;
  const landed = active && t >= equipAt(win);
  const dragging = picked && !landed;
  const aim = smooth(phase(MOVE.aim, MOVE.hover));
  const travel = smooth(phase(MOVE.lift, MOVE.land));
  const lift = outCubic(phase(MOVE.pick, MOVE.lift));
  const release = phase(MOVE.land, MOVE.settle);
  const recoil = Math.sin(Math.PI * release) * (1 - release);
  const flash = landed ? (1 - release) ** 2 : 0;
  const arc = 4 * travel * (1 - travel);
  const x = mix(from.x, to.x, travel);
  const y = mix(from.y, to.y, travel) - 82 * arc;
  const scale = 1 + 0.25 * lift * (1 - smooth(phase(0.55, MOVE.land))) + 0.22 * recoil;
  const exit = smooth(phase(MOVE.land, 0.76));
  const press = Math.sin(Math.PI * phase(MOVE.hover, MOVE.lift));
  const count = phase(MOVE.land, MOVE.count);
  return {
    dragging, landed, flash, recoil, picked,
    focus: active ? smooth(phase(MOVE.aim, MOVE.hover)) : 0,
    destinationFocus: active ? smooth(phase(0.48, 0.59)) : 0,
    held: { x, y, size: mix(from.size, to.size, travel) * scale },
    pointer: {
      x: x + 18 + 62 * (1 - aim) + 54 * exit,
      y: y + 14 - 87 * (1 - aim) + 48 * exit,
      scale: 1 - 0.18 * press - 0.12 * flash,
    },
    power: active ? countAt(count, state.before, state.after, outCubic) : state.before,
    powerPulse: active && state.before !== state.after ? Math.sin(Math.PI * count) * (1 - count) : 0,
  };
}

export type InventoryFrame = ReturnType<typeof inventoryFrame>;
