// D027 快捷背包。行号从 1 起算，十字键每走一格都有独立的按压、位移与到达时刻。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { readRarity, type Rarity } from '../../_lib/src/dungeons/rarity';
import type { Anchor } from '../../_lib/src/gui';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { progress, type Windows } from '../../_lib/src/timing';

export const MENU = { width: 380, firstY: 162, pitch: 100, iconX: 81, size: 74, max: 8 } as const;
export const BEATS = { start: 0.1, stop: 0.4, press: 0.5, lift: 0.55, swap: 0.7, settle: 0.85 } as const;
export const rowY = (index: number) => MENU.firstY + MENU.pitch * index;
export const beatTime = (win: Windows, u: number) => win.in.end + (win.out.start - win.in.end) * u;

export interface Entry {
  id: string;
  name: string;
  power: number | null;
  rarity: Rarity;
  gilded: boolean;
}

export function parseSlot(line: string): Entry | null {
  const [raw = '', power, style = '', ...label] = line.split(/[,，]/).map((s) => s.trim());
  if (!raw || raw === '-') return null;
  const id = raw.includes(':') ? raw : 'minecraft:' + raw;
  if (id.length > 256 || !/^(?!asset:|file:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return null;
  const path = id.slice(id.indexOf(':') + 1);
  if (path.split('/').some((s) => !s || s === '.' || s === '..')) return null;
  const name = label.join(',') || path.replace(/_/g, ' ');
  const hasPower = !!power && Number.isFinite(Number(power));
  return {
    id, name: [...name].slice(0, 36).join(''),
    power: hasPower ? Math.max(0, Math.min(9999, Math.round(Number(power)))) : null,
    rarity: readRarity(style.replace(/\+$/, '')), gilded: style.endsWith('+'),
  };
}

export function menuPlan(params: Readonly<ParamValues>) {
  const slots = str(params.slots, '').trimEnd().split('\n', MENU.max).map(parseSlot);
  const index = (n: number) => Math.max(0, Math.min(slots.length - 1, Math.round(n) - 1));
  const from = index(num(params.from, 1));
  const to = index(num(params.to, 4));
  const replacement = bool(params.replaceItem, false) ? parseSlot(str(params.item, '')) : null;
  if (replacement) {
    const name = str(params.name, '').trim() || replacement.name;
    slots[to] = { ...(slots[to] ?? replacement), id: replacement.id, name };
  }
  const distance = Math.abs(to - from);
  const direction = Math.sign(to - from);
  const steps = Array.from({ length: distance }, (_, i) => BEATS.start + (BEATS.stop - BEATS.start) * (i + 1) / distance);
  const canSwap = !!slots[to] && from !== to;
  return { slots, from, to, steps, direction, canSwap };
}

export type MenuPlan = ReturnType<typeof menuPlan>;

export function menuLayout(stage: Pick<StageInfo, 'width' | 'height'>, count: number, params: Readonly<ParamValues>) {
  const left = params.side === 'left';
  const side = left ? -1 : 1;
  const anchor: Anchor = params.anchor === 'top' ? (left ? 'topLeft' : 'topRight')
    : params.anchor === 'bottom' ? (left ? 'bottomLeft' : 'bottomRight')
    : left ? 'left' : 'right';
  const footer = rowY(count - 1) + 115;
  const block = refBlock(stage, MENU.width, footer + 74, {
    anchor, scale: num(params.scale, 1), margin: num(params.margin, 44),
  });
  const center = block.x(block.width / 2);
  const halfWidth = block.width * block.k / 2;
  const outside = side * (stage.width / 2 + halfWidth);
  const slack = Math.max(0, stage.width / 2 + side * center - halfWidth);
  const bounce = Math.min(17 * block.k, slack);
  return { block, side, center, outside, bounce, footer };
}

export type MenuLayout = ReturnType<typeof menuLayout>;
const smooth = (v: number) => v * v * (3 - 2 * v);
const mix = (a: number, b: number, v: number) => a + (b - a) * v;

export function menuFrame(t: number, win: Windows, plan: MenuPlan, layout: MenuLayout) {
  const { from, to, steps, direction, canSwap } = plan;
  const { outside, center, bounce, side, footer } = layout;
  const entry = progress(t, win.in);
  const exit = progress(t, win.out);
  const appear = 1 - (1 - Math.min(1, entry / 0.78)) ** 3;
  const recoil = Math.sin(Math.PI * Math.max(0, (entry - 0.56) / 0.44));
  const x = mix(outside, center, appear) - side * bounce * recoil;
  const slideX = mix(x, outside, exit ** 2);
  const alpha = Math.min(1, entry * 3) * (1 - exit ** 3);
  const phase = (a: number, b: number) => progress(t, { start: beatTime(win, a), end: beatTime(win, b) });

  // 分段求值，跳帧、逆播时不需要累计点击次数。
  let index = from;
  let tap = 0;
  let start: number = BEATS.start;
  for (const end of steps) {
    const p = phase(start, end);
    index += direction * smooth(Math.max(0, (p - 0.18) / 0.82));
    tap += Math.sin(Math.PI * p) ** 2;
    start = end;
  }
  const press = canSwap ? Math.sin(Math.PI * phase(BEATS.press, BEATS.lift)) : 0;
  const travel = smooth(phase(BEATS.lift, BEATS.swap));
  const flying = canSwap && t >= beatTime(win, BEATS.lift) && t < beatTime(win, BEATS.swap);
  const swapped = canSwap && t >= beatTime(win, BEATS.swap);
  const settle = phase(BEATS.swap, BEATS.settle);
  const pop = swapped ? Math.sin(Math.PI * settle) * (1 - settle) : 0;
  const arc = 4 * travel * (1 - travel);
  return {
    slideX, alpha, index, tap, press, flying, swapped, pop,
    flash: swapped ? (1 - settle) ** 2 : 0,
    active: swapped ? to : from,
    selectedY: rowY(index),
    held: {
      x: MENU.iconX + 32 * arc, y: mix(rowY(to), footer, travel),
      size: MENU.size * (1 + 0.24 * arc),
    },
    oldScale: canSwap ? 1 - travel : 1,
  };
}

export type MenuFrame = ReturnType<typeof menuFrame>;
